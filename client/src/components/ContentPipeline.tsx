import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { sanitizeHtml } from "@/lib/sanitize";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  Sparkles,
  Check,
  X,
  ChevronRight,
  FileText,
  Clock,
  Eye,
  Calendar,
  RefreshCw,
  Trash2,
  Send,
  BookOpen,
  Lightbulb,
  ChevronDown,
  ChevronUp,
  Save,
  Edit,
  Target,
  Users,
  Link2,
  ExternalLink,
  BarChart3,
  TrendingUp,
  TrendingDown,
  Search,
  MessageSquare,
  Plus,
  CheckCircle,
  Zap,
  DollarSign,
  Brain,
  Hash,
  Quote,
  List,
  BookOpenCheck,
  FileBarChart,
  Linkedin,
  Facebook,
  Copy,
  Play,
  Settings,
  ToggleLeft,
  ToggleRight,
  Rocket,
  ImageIcon,
  Camera,
  Sun,
  Palette,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ContentProposal {
  id: string;
  keyword: string;
  title: string;
  reasoning: string;
  introPreview: string;
  status: string;
  outline: string | null;
  generatedContent: string | null;
  articleId: string | null;
  categoryId: string | null;
  targetAudience: string | null;
  tone: string | null;
  articleLength: string | null;
  scheduledDate: string | null;
  internalLinks: string | null;
  externalLinks: string | null;
  faqItems: string | null;
  structuredDataJson: string | null;
  featuredImageUrl: string | null;
  plannedImageCount: number | null;
  contentGoal: string | null;
  contentGoals: string | null;
  searchIntent: string | null;
  editorialNotes: string | null;
  keywordVolume: number | null;
  keywordDifficulty: number | null;
  keywordCpc: string | null;
  keywordCompetition: string | null;
  keywordTrend: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PipelineSettings {
  id: string;
  articlesPerWeek: number;
  focusKeywords: string | null;
  focusTopics: string | null;
  defaultTone: string | null;
  defaultAudience: string | null;
  defaultLength: string | null;
  autoGenerateProposals: boolean;
  autoPublish: boolean;
  daysBeforePublish: number | null;
  lastProposalGeneratedAt: string | null;
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

interface KeywordSuggestion {
  id: string;
  keyword: string;
  searchVolume: number | null;
  difficulty: number | null;
  trend: string | null;
  suggested: boolean;
  used: boolean;
  createdAt: string;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; dot: string; icon: any }> = {
  suggested: { label: "Foreslått", color: "text-blue-600", bg: "bg-blue-50", dot: "bg-blue-500", icon: Lightbulb },
  approved: { label: "Godkjent", color: "text-amber-600", bg: "bg-amber-50", dot: "bg-amber-500", icon: Check },
  structured: { label: "Strukturert", color: "text-purple-600", bg: "bg-purple-50", dot: "bg-purple-500", icon: BookOpen },
  written: { label: "Skrevet", color: "text-green-600", bg: "bg-green-50", dot: "bg-green-500", icon: FileText },
  published: { label: "Publisert", color: "text-emerald-700", bg: "bg-emerald-50", dot: "bg-emerald-500", icon: Send },
  rejected: { label: "Avvist", color: "text-red-600", bg: "bg-red-50", dot: "bg-red-400", icon: X },
};

const PIPELINE_STEPS = ["suggested", "approved", "structured", "written", "published"];

type PipelineView = "inbox" | "keywords" | "calendar";

interface ImagePlanPreview {
  motifCategory: string;
  motifLabel: string;
  composition: string;
  compositionLabel: string;
  lighting: string;
  lightingLabel: string;
  colorTone: string;
  colorToneLabel: string;
  sourcePreference: "ai" | "pexels";
  sceneInstruction: string;
}

function ImagePreviewPanel({ proposalId }: { proposalId: string }) {
  const { data: imagePlan, isLoading } = useQuery<ImagePlanPreview>({
    queryKey: ["image-plan", proposalId],
    queryFn: () => apiRequest<ImagePlanPreview>(`/api/admin/pipeline/proposals/${proposalId}/image-plan`, { method: "POST" }),
    staleTime: 5 * 60 * 1000,
    enabled: !!proposalId,
  });

  if (isLoading) {
    return (
      <div className="bg-stone-50 border border-stone-200 p-3 flex items-center gap-2 text-xs text-stone-500" data-testid={`image-plan-loading-${proposalId}`}>
        <RefreshCw size={12} className="animate-spin" />
        Laster bildeplan...
      </div>
    );
  }

  if (!imagePlan) return null;

  return (
    <div className="bg-gradient-to-r from-stone-50 to-amber-50/30 border border-stone-200 p-3 space-y-2" data-testid={`image-plan-${proposalId}`}>
      <div className="flex items-center gap-2 mb-1">
        <ImageIcon size={13} className="text-stone-600" />
        <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide">Planlagt bildestil</span>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <Camera size={11} className="text-stone-400" />
          <span className="text-stone-500">Motiv:</span>
          <span className="text-stone-700 font-medium truncate">{imagePlan.motifLabel.split("—")[0].trim()}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Eye size={11} className="text-stone-400" />
          <span className="text-stone-500">Komposisjon:</span>
          <span className="text-stone-700 font-medium truncate">{imagePlan.compositionLabel.split(",")[0]}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Sun size={11} className="text-stone-400" />
          <span className="text-stone-500">Lys:</span>
          <span className="text-stone-700 font-medium truncate">{imagePlan.lightingLabel.split(",")[0]}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Palette size={11} className="text-stone-400" />
          <span className="text-stone-500">Kilde:</span>
          <span className={`font-medium ${imagePlan.sourcePreference === "ai" ? "text-purple-600" : "text-blue-600"}`}>
            {imagePlan.sourcePreference === "ai" ? "AI-generert" : "Pexels stock"}
          </span>
        </div>
      </div>
      {imagePlan.sceneInstruction && (
        <p className="text-[11px] text-stone-500 italic border-t border-stone-100 pt-1.5 mt-1">
          {imagePlan.sceneInstruction.length > 120
            ? imagePlan.sceneInstruction.substring(0, 120) + "..."
            : imagePlan.sceneInstruction}
        </p>
      )}
    </div>
  );
}

function ArticleImageActions({ articleId, featuredImageUrl }: { articleId: string; featuredImageUrl?: string | null }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const regenerateMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/admin/content-review/${articleId}/regenerate-image`, { method: "POST" }),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
      toast({ title: "Bilde regenerert", description: "Nytt bilde har blitt generert." });
    },
    onError: (err: Error) => {
      toast({ title: "Feil", description: err.message, variant: "destructive" });
    },
  });

  if (!articleId) return null;

  return (
    <div className="bg-stone-50 border border-stone-200 p-3 space-y-2" data-testid={`image-actions-${articleId}`}>
      <div className="flex items-center gap-2">
        <ImageIcon size={13} className="text-stone-600" />
        <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide">Bilder</span>
      </div>
      {featuredImageUrl && (
        <div className="flex items-center gap-3">
          <img
            src={featuredImageUrl}
            alt="Utvalgt bilde"
            className="w-16 h-10 object-cover border border-stone-200"
            data-testid={`img-featured-${articleId}`}
          />
          <div className="flex-1">
            <p className="text-xs text-stone-600">Utvalgt bilde</p>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          className="text-xs h-7 rounded-none"
          onClick={() => regenerateMutation.mutate()}
          disabled={regenerateMutation.isPending}
          data-testid={`button-regenerate-image-${articleId}`}
        >
          {regenerateMutation.isPending ? (
            <RefreshCw size={11} className="animate-spin mr-1" />
          ) : (
            <RefreshCw size={11} className="mr-1" />
          )}
          Regenerer
        </Button>
      </div>
    </div>
  );
}

export function ContentPipeline({ onOpenWizard, queueMode }: { onOpenWizard?: () => void; queueMode?: boolean } = {}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeView, setActiveView] = useState<PipelineView>("inbox");
  const [statusFilter, setStatusFilter] = useState<string>(queueMode ? "suggested" : "all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailProposal, setDetailProposal] = useState<ContentProposal | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(new Date());

  const { data: allProposals = [] } = useQuery<ContentProposal[]>({
    queryKey: ["pipeline-proposals", "all"],
    queryFn: () => apiRequest<ContentProposal[]>("/api/admin/pipeline/proposals"),
  });

  const { data: proposals = [], isLoading } = useQuery<ContentProposal[]>({
    queryKey: ["pipeline-proposals", statusFilter],
    queryFn: () => {
      const params = statusFilter !== "all" ? `?status=${statusFilter}` : "";
      return apiRequest<ContentProposal[]>(`/api/admin/pipeline/proposals${params}`);
    },
  });

  const { data: settings } = useQuery<PipelineSettings>({
    queryKey: ["pipeline-settings"],
    queryFn: () => apiRequest<PipelineSettings>("/api/admin/pipeline/settings"),
  });

  const { data: articles = [] } = useQuery<{ id: string; slug: string }[]>({
    queryKey: ["articles"],
    queryFn: () => apiRequest<{ id: string; slug: string }[]>("/api/articles"),
  });

  const articleSlugMap = useMemo(() => {
    const map = new Map<string, string>();
    articles.forEach(a => map.set(a.id, a.slug));
    return map;
  }, [articles]);

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const generateProposalsMutation = useMutation({
    mutationFn: (count: number) =>
      apiRequest("/api/admin/pipeline/generate-proposals", {
        method: "POST",
        body: JSON.stringify({ count }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const approveMutation = useMutation({
    mutationFn: ({ id, scheduledDate, categoryId }: { id: string; scheduledDate?: string; categoryId?: string }) =>
      apiRequest(`/api/admin/pipeline/proposals/${id}/approve`, {
        method: "POST",
        body: JSON.stringify({ scheduledDate, categoryId }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const generateOutlineMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/pipeline/proposals/${id}/generate-outline`, {
        method: "POST",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const generateArticleMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/pipeline/proposals/${id}/generate-article`, {
        method: "POST",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const publishMutation = useMutation({
    mutationFn: ({ id, asDraft }: { id: string; asDraft: boolean }) =>
      apiRequest(`/api/admin/pipeline/proposals/${id}/publish`, {
        method: "POST",
        body: JSON.stringify({ asDraft }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/pipeline/proposals/${id}/reject`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/pipeline/proposals/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const runFullPipelineMutation = useMutation({
    mutationFn: ({ id, autoPublish }: { id: string; autoPublish?: boolean }) =>
      apiRequest(`/api/admin/pipeline/proposals/${id}/run-full`, {
        method: "POST",
        body: JSON.stringify({ autoPublish }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({ title: "Pipeline fullført", description: "Artikkelen har gått gjennom hele pipelinen" });
    },
    onError: (err: any) => {
      toast({ title: err.message || "Pipeline feilet", variant: "destructive" });
    },
  });

  const toggleAutoPublishMutation = useMutation({
    mutationFn: (autoPublish: boolean) =>
      apiRequest("/api/admin/pipeline/settings", {
        method: "PUT",
        body: JSON.stringify({ autoPublish }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
      toast({ title: "Innstilling oppdatert" });
    },
  });

  const statusCounts = allProposals.reduce((acc, p) => {
    acc[p.status] = (acc[p.status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const seoKpis = useMemo(() => {
    const withSeo = allProposals.filter(p => p.keywordVolume !== null || p.keywordDifficulty !== null);
    const withoutSeo = allProposals.filter(p => p.keywordVolume === null && p.keywordDifficulty === null && p.status !== "rejected");
    const totalVolume = withSeo.reduce((sum, p) => sum + (p.keywordVolume || 0), 0);
    const avgKd = withSeo.length > 0 ? Math.round(withSeo.reduce((sum, p) => sum + (p.keywordDifficulty || 0), 0) / withSeo.length) : 0;
    const publishedCount = allProposals.filter(p => p.status === "published").length;
    const activeCount = allProposals.filter(p => !["rejected", "published"].includes(p.status)).length;

    const estimatedTokens = allProposals.reduce((sum, p) => {
      let tokens = 0;
      if (p.outline) tokens += Math.round(p.outline.length / 4);
      if (p.generatedContent) tokens += Math.round(p.generatedContent.length / 4);
      if (p.status !== "suggested") tokens += 2000;
      return sum + tokens;
    }, 0);
    const costPerMillionTokens = settings?.defaultLength === "long" ? 30 : settings?.defaultLength === "short" ? 5 : 15;
    const estimatedCost = (estimatedTokens / 1000000) * costPerMillionTokens;

    const generationCount = allProposals.filter(p => p.generatedContent).length;
    const outlineCount = allProposals.filter(p => p.outline).length;

    return {
      totalVolume,
      avgKd,
      withSeoCount: withSeo.length,
      withoutSeoCount: withoutSeo.length,
      publishedCount,
      activeCount,
      estimatedTokens,
      estimatedCost,
      generationCount,
      outlineCount,
    };
  }, [allProposals, settings]);

  const getNextAction = (proposal: ContentProposal) => {
    switch (proposal.status) {
      case "suggested":
        return {
          label: "Godkjenn tema",
          icon: Check,
          action: () => approveMutation.mutate({ id: proposal.id }),
          loading: approveMutation.isPending,
        };
      case "approved":
        return {
          label: "Lag struktur",
          icon: BookOpen,
          action: () => generateOutlineMutation.mutate(proposal.id),
          loading: generateOutlineMutation.isPending,
        };
      case "structured":
        return {
          label: "Skriv artikkel",
          icon: FileText,
          action: () => generateArticleMutation.mutate(proposal.id),
          loading: generateArticleMutation.isPending,
        };
      case "written":
        return {
          label: "Publiser",
          icon: Send,
          action: () => publishMutation.mutate({ id: proposal.id, asDraft: false }),
          loading: publishMutation.isPending,
        };
      default:
        return null;
    }
  };

  return (
    <div className="space-y-0">
      <div className="flex items-center justify-between pb-6">
        <div>
          <h2 className="text-2xl font-bold text-stone-900">Innholdsproduksjon</h2>
          <p className="text-stone-500 mt-1">Søkeord, AI-generering og redaksjonell pipeline i ett</p>
        </div>
        <div className="flex border border-stone-200 divide-x divide-stone-200">
          {([
            { key: "inbox" as const, label: "Pipeline", icon: Zap },
            { key: "keywords" as const, label: "Søkeord", icon: Search },
            { key: "calendar" as const, label: "Kalender", icon: Calendar },
          ]).map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveView(tab.key)}
              className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium transition-colors ${
                activeView === tab.key
                  ? "bg-stone-900 text-white"
                  : "bg-white text-stone-600 hover:bg-stone-50"
              }`}
              data-testid={`button-pipeline-${tab.key}`}
            >
              <tab.icon size={15} />
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <SeoKpiRow kpis={seoKpis} />

      <div className="border-t border-stone-200 py-5">
        <div className="flex items-center gap-0">
          {PIPELINE_STEPS.map((step, i) => {
            const config = STATUS_CONFIG[step];
            const count = statusCounts[step] || 0;
            const isActive = statusFilter === step;
            return (
              <div key={step} className="flex items-center flex-1">
                <button
                  onClick={() => { setStatusFilter(isActive ? "all" : step); setActiveView("inbox"); }}
                  className={`flex items-center gap-3 px-4 py-3 flex-1 border transition-all ${
                    isActive
                      ? `${config.bg} border-current ${config.color}`
                      : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
                  }`}
                  data-testid={`button-filter-${step}`}
                >
                  <div className={`w-2 h-2 rounded-full shrink-0 ${config.dot}`} />
                  <div className="text-left min-w-0">
                    <div className="text-xs font-medium truncate">{config.label}</div>
                    <div className="text-lg font-bold text-stone-900">{count}</div>
                  </div>
                </button>
                {i < PIPELINE_STEPS.length - 1 && (
                  <ChevronRight size={14} className="text-stone-500 mx-0.5 shrink-0" />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {activeView === "inbox" && (
        <InboxView
          proposals={proposals}
          categories={categories}
          isLoading={isLoading}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          expandedId={expandedId}
          setExpandedId={setExpandedId}
          setDetailProposal={setDetailProposal}
          getNextAction={getNextAction}
          generateProposalsMutation={generateProposalsMutation}
          rejectMutation={rejectMutation}
          deleteMutation={deleteMutation}
          publishMutation={publishMutation}
          articleSlugMap={articleSlugMap}
          onOpenWizard={onOpenWizard}
          queueMode={queueMode}
        />
      )}

      {activeView === "keywords" && (
        <KeywordsView />
      )}

      {activeView === "calendar" && (
        <CalendarView
          proposals={proposals}
          allProposals={allProposals}
          calendarMonth={calendarMonth}
          setCalendarMonth={setCalendarMonth}
          setDetailProposal={setDetailProposal}
          getNextAction={getNextAction}
          settings={settings}
          toggleAutoPublishMutation={toggleAutoPublishMutation}
          runFullPipelineMutation={runFullPipelineMutation}
          categories={categories}
        />
      )}

      {detailProposal && (
        <ProposalDetailDialog
          proposal={detailProposal}
          onClose={() => setDetailProposal(null)}
          categories={categories}
          getNextAction={getNextAction}
          publishMutation={publishMutation}
          articleSlugMap={articleSlugMap}
          runFullPipelineMutation={runFullPipelineMutation}
        />
      )}
    </div>
  );
}

function SeoKpiRow({ kpis }: { kpis: { totalVolume: number; avgKd: number; withSeoCount: number; withoutSeoCount: number; publishedCount: number; activeCount: number; estimatedTokens: number; estimatedCost: number; generationCount: number; outlineCount: number } }) {
  const kdColor = kpis.avgKd <= 30 ? "text-green-600" : kpis.avgKd <= 60 ? "text-amber-600" : "text-red-600";
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-0 border border-stone-200 divide-x divide-y sm:divide-y-0 divide-stone-200 bg-white" data-testid="seo-kpi-row">
      <div className="px-4 py-3">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
          <BarChart3 size={11} />
          Søkevolum
        </div>
        <p className="text-lg font-bold text-stone-900 mt-0.5">{formatVolume(kpis.totalVolume)}<span className="text-xs font-normal text-stone-500">/mnd</span></p>
      </div>
      <div className="px-4 py-3">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
          <Target size={11} />
          Gj.snitt KD
        </div>
        <p className={`text-lg font-bold mt-0.5 ${kdColor}`}>{kpis.avgKd}<span className="text-xs font-normal text-stone-500">/100</span></p>
      </div>
      <div className="px-4 py-3">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
          <FileBarChart size={11} />
          SEO-dekning
        </div>
        <p className="text-lg font-bold text-stone-900 mt-0.5">{kpis.withSeoCount}<span className="text-xs font-normal text-stone-500">/{kpis.withSeoCount + kpis.withoutSeoCount}</span></p>
      </div>
      <div className="px-4 py-3">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
          <Brain size={11} />
          AI-genereringer
        </div>
        <p className="text-lg font-bold text-stone-900 mt-0.5">{kpis.generationCount}<span className="text-xs font-normal text-stone-500"> artikler</span></p>
      </div>
      <div className="px-4 py-3">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
          <Hash size={11} />
          Tokens (est.)
        </div>
        <p className="text-lg font-bold text-stone-900 mt-0.5">{kpis.estimatedTokens > 1000000 ? `${(kpis.estimatedTokens / 1000000).toFixed(1)}M` : kpis.estimatedTokens > 1000 ? `${(kpis.estimatedTokens / 1000).toFixed(0)}K` : kpis.estimatedTokens}</p>
      </div>
      <div className="px-4 py-3">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-500 uppercase tracking-wider">
          <DollarSign size={11} />
          LLM-kostnad (est.)
        </div>
        <p className="text-lg font-bold text-stone-900 mt-0.5">${kpis.estimatedCost.toFixed(2)}</p>
      </div>
    </div>
  );
}

function InboxView({
  proposals,
  categories,
  isLoading,
  statusFilter,
  setStatusFilter,
  expandedId,
  setExpandedId,
  setDetailProposal,
  getNextAction,
  generateProposalsMutation,
  rejectMutation,
  deleteMutation,
  publishMutation,
  articleSlugMap,
  onOpenWizard,
  queueMode,
}: {
  proposals: ContentProposal[];
  categories: Category[];
  isLoading: boolean;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  expandedId: string | null;
  setExpandedId: (s: string | null) => void;
  setDetailProposal: (p: ContentProposal | null) => void;
  getNextAction: (p: ContentProposal) => any;
  generateProposalsMutation: any;
  rejectMutation: any;
  deleteMutation: any;
  publishMutation: any;
  articleSlugMap: Map<string, string>;
  onOpenWizard?: () => void;
  queueMode?: boolean;
}) {
  return (
    <div className="space-y-0">
      <div className="flex items-center justify-between py-4 border-t border-stone-200">
        <div className="flex gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-44 border-stone-200 rounded-none" data-testid="select-status-filter">
              <SelectValue placeholder="Filtrer status" />
            </SelectTrigger>
            <SelectContent>
              {!queueMode && <SelectItem value="all">Alle statuser</SelectItem>}
              <SelectItem value="suggested">Foreslått</SelectItem>
              <SelectItem value="approved">Godkjent</SelectItem>
              <SelectItem value="structured">Strukturert</SelectItem>
              <SelectItem value="written">Skrevet</SelectItem>
              {!queueMode && <SelectItem value="published">Publisert</SelectItem>}
              <SelectItem value="rejected">Avvist</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button
          onClick={() => generateProposalsMutation.mutate(5)}
          disabled={generateProposalsMutation.isPending}
          className="bg-stone-900 hover:bg-stone-800 text-white rounded-none"
          data-testid="button-generate-proposals"
        >
          {generateProposalsMutation.isPending ? (
            <RefreshCw size={16} className="mr-2 animate-spin" />
          ) : (
            <Sparkles size={16} className="mr-2" />
          )}
          Generer nye forslag
        </Button>
      </div>

      {isLoading ? (
        <div className="text-center py-16 text-stone-500 border-t border-stone-200">Laster forslag...</div>
      ) : proposals.length === 0 ? (
        <div className="text-center py-16 border-t border-stone-200">
          <Lightbulb size={40} className="mx-auto text-stone-500 mb-3" />
          <h3 className="text-base font-medium text-stone-700 mb-1">Ingen forslag ennå</h3>
          <p className="text-sm text-stone-500 mb-4">Klikk «Generer nye forslag» for å la AI foreslå artikkelideer</p>
          {onOpenWizard && (
            <button
              onClick={onOpenWizard}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#D4AF37] text-white text-xs font-semibold hover:bg-[#C4A030] transition-colors"
              data-testid="button-pipeline-empty-wizard"
            >
              <Rocket size={13} />
              Start produksjonsveiviser
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-stone-200 border-t border-stone-200">
          {proposals.map(proposal => {
            const config = STATUS_CONFIG[proposal.status] || STATUS_CONFIG.suggested;
            const nextAction = getNextAction(proposal);
            const isExpanded = expandedId === proposal.id;

            return (
              <div
                key={proposal.id}
                className={`transition-colors ${isExpanded ? "bg-stone-50" : "bg-white hover:bg-stone-50/50"}`}
                data-testid={`card-proposal-${proposal.id}`}
              >
                <div className="py-3.5 px-1 flex items-center gap-4">
                  <div className={`w-1.5 h-10 shrink-0 ${config.dot}`} />

                  {proposal.featuredImageUrl && (
                    <div className="w-12 h-12 shrink-0 border border-stone-100 overflow-hidden bg-stone-50">
                      <img src={proposal.featuredImageUrl} alt="" className="w-full h-full object-cover" data-testid={`img-pipeline-preview-${proposal.id}`} />
                    </div>
                  )}

                  <button
                    className="flex-1 text-left min-w-0"
                    onClick={() => setExpandedId(isExpanded ? null : proposal.id)}
                  >
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 ${config.bg} ${config.color}`}>
                        <config.icon size={11} />
                        {config.label}
                      </span>
                      <span className="text-xs text-stone-500">
                        {new Date(proposal.createdAt).toLocaleDateString("nb-NO")}
                      </span>
                      {proposal.scheduledDate && (
                        <span className="text-xs text-stone-500 flex items-center gap-1">
                          <Clock size={10} />
                          {new Date(proposal.scheduledDate).toLocaleDateString("nb-NO")}
                        </span>
                      )}
                      {proposal.searchIntent && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 bg-stone-100 text-stone-500">
                          {intentLabels[proposal.searchIntent]?.short || proposal.searchIntent}
                        </span>
                      )}
                    </div>
                    <h3 className="font-medium text-stone-900 truncate">{proposal.title}</h3>
                    <div className="flex items-center gap-3 mt-1">
                      <p className="text-sm text-stone-500 truncate flex-1">{proposal.keyword}</p>
                      {proposal.keywordVolume !== null && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 bg-blue-50 text-blue-700 shrink-0" data-testid={`badge-volume-${proposal.id}`}>
                          <BarChart3 size={9} />
                          {formatVolume(proposal.keywordVolume)}/mnd
                        </span>
                      )}
                      {proposal.keywordDifficulty !== null && (
                        <DifficultyBadge value={proposal.keywordDifficulty} />
                      )}
                      {proposal.keywordCpc && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 bg-green-50 text-green-700 shrink-0">
                          ${parseFloat(proposal.keywordCpc).toFixed(2)}
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {nextAction && (
                      <Button
                        size="sm"
                        onClick={nextAction.action}
                        disabled={nextAction.loading}
                        className="bg-stone-900 hover:bg-stone-800 text-white text-xs h-8 rounded-none"
                        data-testid={`button-action-${proposal.id}`}
                      >
                        {nextAction.loading ? (
                          <RefreshCw size={13} className="animate-spin mr-1" />
                        ) : (
                          <nextAction.icon size={13} className="mr-1" />
                        )}
                        {nextAction.label}
                      </Button>
                    )}
                    <button
                      onClick={() => setDetailProposal(proposal)}
                      className="p-1.5 text-stone-500 hover:text-stone-700 transition-colors"
                      data-testid={`button-detail-${proposal.id}`}
                    >
                      <Eye size={15} />
                    </button>
                    {proposal.status !== "published" && (
                      <button
                        onClick={() => rejectMutation.mutate(proposal.id)}
                        className="p-1.5 text-stone-500 hover:text-red-500 transition-colors"
                        data-testid={`button-reject-${proposal.id}`}
                      >
                        <X size={15} />
                      </button>
                    )}
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : proposal.id)}
                      className="p-1.5 text-stone-500"
                    >
                      {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="pl-7 pr-4 pb-4 space-y-3">
                    <div className="border-t border-stone-200 pt-3">
                      <p className="text-xs font-medium text-stone-500 uppercase tracking-wide mb-1">Begrunnelse</p>
                      <p className="text-sm text-stone-700 leading-relaxed">{proposal.reasoning}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-stone-500 uppercase tracking-wide mb-1">Intro-forhåndsvisning</p>
                      <p className="text-sm text-stone-600 italic leading-relaxed">{proposal.introPreview}</p>
                    </div>

                    {proposal.outline && (
                      <OutlinePreview outline={proposal.outline} />
                    )}

                    {(proposal.status === "approved" || proposal.status === "structured") && (
                      <ImagePreviewPanel proposalId={proposal.id} />
                    )}

                    {proposal.generatedContent && (
                      <ArticlePreview content={proposal.generatedContent} status={proposal.status} slug={proposal.articleId ? articleSlugMap.get(proposal.articleId) : null} />
                    )}

                    {(proposal.status === "written" || proposal.status === "published") && proposal.articleId && (
                      <ArticleImageActions articleId={proposal.articleId} featuredImageUrl={proposal.featuredImageUrl} />
                    )}

                    <div className="flex items-center gap-2 pt-2 border-t border-stone-100">
                      {proposal.status === "written" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs h-8 rounded-none"
                          onClick={() => publishMutation.mutate({ id: proposal.id, asDraft: true })}
                          data-testid={`button-draft-${proposal.id}`}
                        >
                          <Edit size={13} className="mr-1" /> Lagre som utkast
                        </Button>
                      )}
                      <button
                        onClick={() => deleteMutation.mutate(proposal.id)}
                        className="text-xs text-stone-500 hover:text-red-500 transition-colors ml-auto flex items-center gap-1"
                        data-testid={`button-delete-${proposal.id}`}
                      >
                        <Trash2 size={13} /> Slett
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function KeywordsView() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [topic, setTopic] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedKeywords, setGeneratedKeywords] = useState<string[]>([]);

  const { data: savedKeywords, isLoading } = useQuery<KeywordSuggestion[]>({
    queryKey: ["keywords"],
    queryFn: () => apiRequest<KeywordSuggestion[]>("/api/keywords"),
  });

  const createKeywordMutation = useMutation({
    mutationFn: (keyword: string) =>
      apiRequest("/api/keywords", {
        method: "POST",
        body: JSON.stringify({ keyword }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const markAsUsedMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/keywords/${id}/use`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const deleteKeywordMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/keywords/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords"] });
    },
  });

  const handleGenerateKeywords = async () => {
    if (!topic.trim()) return;
    setIsGenerating(true);
    try {
      const data = await apiRequest<string[]>("/api/ai/generate-keywords", {
        method: "POST",
        body: JSON.stringify({ topic, count: 15 }),
      });
      setGeneratedKeywords(data);
    } catch (error: any) {
      toast({ title: error.message || "Kunne ikke generere søkeord", variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveKeyword = (keyword: string) => {
    createKeywordMutation.mutate(keyword);
    setGeneratedKeywords(prev => prev.filter(k => k !== keyword));
  };

  const handleSaveAllKeywords = () => {
    generatedKeywords.forEach(keyword => createKeywordMutation.mutate(keyword));
    setGeneratedKeywords([]);
  };

  const unusedKeywords = savedKeywords?.filter(k => !k.used) || [];
  const usedKeywords = savedKeywords?.filter(k => k.used) || [];

  const presetTopics = [
    { topic: "betakaroten hud", description: "Hudpleie og betakaroten" },
    { topic: "solbrun uten sol", description: "Naturlig brunfarge" },
    { topic: "vitamin A kosttilskudd", description: "Kosttilskudd og vitaminer" },
    { topic: "sommerhud forberedelse", description: "Sesongrelaterte søk" },
    { topic: "antioksidanter hud", description: "Vitenskap og forskning" },
    { topic: "karotenoider mat", description: "Kosthold og ernæring" },
  ];

  return (
    <div className="border-t border-stone-200 pt-5 space-y-6">
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="border border-stone-200 bg-white p-5">
          <h3 className="font-medium text-stone-900 mb-4 flex items-center gap-2">
            <Sparkles size={16} className="text-amber-500" />
            AI Søkeordgenerering
          </h3>
          <div className="space-y-3">
            <div>
              <Input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="f.eks. betakaroten for hud, solbrunhet tips"
                className="rounded-none border-stone-200"
                data-testid="input-keyword-topic"
                onKeyDown={(e) => e.key === "Enter" && handleGenerateKeywords()}
              />
              <p className="text-[11px] text-stone-500 mt-1">AI genererer 15 relaterte søkeordforslag</p>
            </div>
            <Button
              onClick={handleGenerateKeywords}
              disabled={isGenerating || !topic.trim()}
              className="w-full bg-stone-900 hover:bg-stone-800 text-white rounded-none"
              data-testid="button-generate-keywords"
            >
              {isGenerating ? <RefreshCw size={15} className="mr-2 animate-spin" /> : <Sparkles size={15} className="mr-2" />}
              {isGenerating ? "Genererer..." : "Generer søkeord"}
            </Button>
          </div>

          {generatedKeywords.length > 0 && (
            <div className="mt-5 pt-5 border-t border-stone-200">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-medium text-stone-700">Genererte forslag ({generatedKeywords.length})</h4>
                <Button
                  onClick={handleSaveAllKeywords}
                  size="sm"
                  className="bg-green-600 hover:bg-green-700 text-white rounded-none h-7 text-xs"
                  data-testid="button-save-all-keywords"
                >
                  Lagre alle
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {generatedKeywords.map((kw, i) => (
                  <div key={i} className="flex items-center gap-1 px-2.5 py-1 bg-stone-100 border border-stone-200 text-sm group">
                    <span className="text-stone-800">{kw}</span>
                    <button
                      onClick={() => handleSaveKeyword(kw)}
                      className="p-0.5 text-stone-500 hover:text-green-600 transition-colors"
                      data-testid={`button-save-keyword-${i}`}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5 pt-5 border-t border-stone-200">
            <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">Hurtigvalg</p>
            <div className="grid grid-cols-2 gap-1.5">
              {presetTopics.map((item, i) => (
                <button
                  key={i}
                  onClick={() => setTopic(item.topic)}
                  className="text-left p-2.5 bg-stone-50 hover:bg-stone-100 border border-stone-100 transition-colors"
                  data-testid={`button-preset-topic-${i}`}
                >
                  <p className="text-sm font-medium text-stone-800">{item.topic}</p>
                  <p className="text-[10px] text-stone-500">{item.description}</p>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="border border-stone-200 bg-white p-5">
            <h3 className="text-sm font-medium text-stone-700 mb-3">
              Ubrukte søkeord ({unusedKeywords.length})
            </h3>
            {isLoading ? (
              <p className="text-stone-500 text-sm">Laster...</p>
            ) : unusedKeywords.length > 0 ? (
              <div className="space-y-1.5 max-h-[300px] overflow-y-auto">
                {unusedKeywords.map(kw => (
                  <div key={kw.id} className="flex items-center justify-between p-2.5 bg-stone-50 border border-stone-100 group">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm text-stone-800 truncate">{kw.keyword}</span>
                      {kw.trend && (
                        <span className={`text-[10px] px-1.5 py-0.5 ${kw.trend === "up" ? "bg-green-50 text-green-700" : kw.trend === "down" ? "bg-red-50 text-red-700" : "bg-stone-100 text-stone-500"}`}>
                          {kw.trend === "up" ? "↑" : kw.trend === "down" ? "↓" : "→"}
                        </span>
                      )}
                      {kw.searchVolume && (
                        <span className="text-[10px] text-stone-500">{kw.searchVolume}/mnd</span>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => markAsUsedMutation.mutate(kw.id)} className="p-1 text-stone-500 hover:text-green-600" data-testid={`button-use-keyword-${kw.id}`}>
                        <CheckCircle size={14} />
                      </button>
                      <button onClick={() => deleteKeywordMutation.mutate(kw.id)} className="p-1 text-stone-500 hover:text-red-600" data-testid={`button-delete-keyword-${kw.id}`}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-stone-500">Ingen lagrede søkeord. Bruk AI-generatoren.</p>
            )}
          </div>

          <div className="border border-stone-200 bg-white p-5">
            <h3 className="text-sm font-medium text-stone-700 mb-3">
              Brukte søkeord ({usedKeywords.length})
            </h3>
            {usedKeywords.length > 0 ? (
              <div className="space-y-1 max-h-[200px] overflow-y-auto">
                {usedKeywords.map(kw => (
                  <div key={kw.id} className="flex items-center justify-between p-2 bg-green-50/50 border border-green-100">
                    <div className="flex items-center gap-2">
                      <CheckCircle size={12} className="text-green-600" />
                      <span className="text-sm text-stone-600">{kw.keyword}</span>
                    </div>
                    <span className="text-[10px] text-stone-500">{new Date(kw.createdAt).toLocaleDateString("nb-NO")}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-stone-500">Ingen brukte søkeord ennå.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function OutlinePreview({ outline }: { outline: string }) {
  let parsed;
  try { parsed = JSON.parse(outline); } catch { return null; }
  if (!parsed?.outline) return null;

  return (
    <div>
      <p className="text-xs font-medium text-stone-500 uppercase tracking-wide mb-2">Artikkelstruktur</p>
      <div className="border border-stone-200 p-3 space-y-1">
        {parsed.outline.map((item: any, i: number) => (
          <div key={i} className={`text-sm ${item.type === "h3" ? "pl-4 text-stone-500" : "font-medium text-stone-700"}`}>
            {item.type === "h2" ? "## " : "### "}{item.heading}
          </div>
        ))}
        {parsed.faqItems && parsed.faqItems.length > 0 && (
          <div className="mt-2 pt-2 border-t border-stone-200">
            <p className="text-xs font-medium text-stone-500">FAQ ({parsed.faqItems.length} spørsmål)</p>
          </div>
        )}
        {parsed.estimatedWordCount && (
          <p className="text-xs text-stone-500 mt-1">Estimert lengde: ~{parsed.estimatedWordCount} ord</p>
        )}
      </div>
    </div>
  );
}

function ArticlePreviewModal({ content, onClose }: { content: string; onClose: () => void }) {
  let parsed: any;
  try { parsed = JSON.parse(content); } catch { return null; }

  const wordCount = parsed.content ? parsed.content.replace(/<[^>]+>/g, "").split(/\s+/).length : 0;
  const readTimeMin = Math.ceil(wordCount / 200);
  const today = new Date().toLocaleDateString("nb-NO", { year: "numeric", month: "long", day: "numeric" });

  let definitions: { term: string; definition: string }[] = [];
  if (parsed.definitions) {
    try { definitions = typeof parsed.definitions === "string" ? JSON.parse(parsed.definitions) : parsed.definitions; } catch {}
  }

  let faqSchema: { question: string; answer: string }[] = [];
  if (parsed.faqSchema || parsed.faqItems) {
    try {
      const raw = parsed.faqSchema || parsed.faqItems;
      faqSchema = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {}
  }

  let citations: { title: string; url: string; publisher: string }[] = [];
  if (parsed.citations) {
    try { citations = typeof parsed.citations === "string" ? JSON.parse(parsed.citations) : parsed.citations; } catch {}
  }

  const processedContent = parsed.content ? parsed.content.replace(/<h([23])([^>]*)>(.*?)<\/h([23])>/gi, (full: string, lvl: string, attrs: string, ct: string, lvl2: string) => {
    if (attrs.includes('id="')) return full;
    const text = ct.replace(/<[^>]+>/g, "").trim();
    const id = text.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").replace(/(^-|-$)/g, "");
    return `<h${lvl}${attrs} id="${id}">${ct}</h${lvl2}>`;
  }) : "";

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] p-0 gap-0 overflow-hidden rounded-none">
        <style dangerouslySetInnerHTML={{ __html: `
          .preview-article-content-styles table { width: 100%; border-collapse: collapse; margin: 1.5rem 0; }
          .preview-article-content-styles th { background: #fafaf9; font-weight: 600; color: #1C1C1C; font-family: 'Playfair Display', serif; font-size: 0.875rem; padding: 0.75rem 1rem; text-align: left; border: 1px solid #e7e5e4; }
          .preview-article-content-styles td { padding: 0.75rem 1rem; font-size: 0.875rem; color: #44403c; border: 1px solid #e7e5e4; }
          .preview-article-content-styles .column-layout { display: grid; gap: 1.5rem; margin: 2rem 0; }
          .preview-article-content-styles .column-layout-2 { grid-template-columns: 1fr 1fr; }
          .preview-article-content-styles .column-layout-3 { grid-template-columns: 1fr 1fr 1fr; }
          .preview-article-content-styles .embed-wrapper { margin: 1.5rem 0; }
          .preview-article-content-styles .aspect-video { position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; }
          .preview-article-content-styles .aspect-video iframe { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
        `}} />
        <div className="overflow-y-auto bg-white" style={{ maxHeight: "90vh" }}>
          <DialogHeader className="sr-only">
            <DialogTitle>{parsed.title}</DialogTitle>
          </DialogHeader>

          {parsed.featuredImageUrl && (
            <div className="w-full aspect-[21/9] overflow-hidden bg-stone-100">
              <img src={parsed.featuredImageUrl} alt={parsed.featuredImageAlt || parsed.title} className="w-full h-full object-cover" />
            </div>
          )}

          <div className="max-w-[720px] mx-auto px-8 py-10">
            {parsed.category && (
              <span className="inline-block text-[11px] uppercase tracking-[0.2em] text-[#B8965A] font-medium mb-4">
                {parsed.category}
              </span>
            )}

            <h1 className="text-[2rem] md:text-[2.5rem] font-serif text-stone-900 leading-[1.1] mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
              {parsed.title}
            </h1>

            <div className="flex items-center flex-wrap gap-4 text-[13px] text-stone-400 mb-6">
              <span>{today}</span>
              <span className="w-1 h-1 rounded-full bg-stone-300" />
              <span>{readTimeMin} min lesetid</span>
            </div>

            <div className="flex items-center gap-2 pb-8 border-b border-stone-200" data-testid="preview-section-share">
              <span className="text-[11px] text-stone-400 uppercase tracking-[0.15em] mr-2">Del</span>
              <span
                className="w-8 h-8 flex items-center justify-center text-stone-400 opacity-50 cursor-default"
                data-testid="preview-button-share-facebook"
                title="Facebook (forhåndsvisning)"
              >
                <Facebook size={16} />
              </span>
              <span
                className="w-8 h-8 flex items-center justify-center text-stone-400 opacity-50 cursor-default"
                data-testid="preview-button-share-twitter"
                title="X / Twitter (forhåndsvisning)"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
              </span>
              <span
                className="w-8 h-8 flex items-center justify-center text-stone-400 opacity-50 cursor-default"
                data-testid="preview-button-share-linkedin"
                title="LinkedIn (forhåndsvisning)"
              >
                <Linkedin size={16} />
              </span>
              <span
                className="w-8 h-8 flex items-center justify-center text-stone-400 opacity-50 cursor-default"
                data-testid="preview-button-share-copy"
                title="Kopier lenke (forhåndsvisning)"
              >
                <Copy size={16} />
              </span>
            </div>

            {parsed.shortAnswer && (
              <div className="bg-[#FAF8F5] border-l-2 border-[#B8965A] p-6 mt-8 mb-10">
                <div className="flex items-start gap-3">
                  <Lightbulb size={18} className="text-[#B8965A] mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-[11px] font-semibold text-[#B8965A] uppercase tracking-[0.15em] mb-2">Kort svar</h3>
                    <p className="text-stone-700 leading-relaxed text-[15px]">{parsed.shortAnswer}</p>
                  </div>
                </div>
              </div>
            )}

            {parsed.excerpt && (
              <p className="text-xl text-stone-600 leading-relaxed mb-10 font-serif italic" style={{ fontFamily: "'Playfair Display', serif" }}>
                {parsed.excerpt}
              </p>
            )}

            <div
              className="article-body prose prose-stone prose-lg max-w-none
                prose-headings:font-serif prose-headings:text-stone-900 prose-headings:scroll-mt-24 prose-headings:font-normal
                prose-h2:text-2xl prose-h2:mt-12 prose-h2:mb-4 prose-h2:pb-3 prose-h2:border-b prose-h2:border-stone-100
                prose-h3:text-xl prose-h3:mt-8 prose-h3:mb-3
                prose-p:text-stone-700 prose-p:leading-[1.8] prose-p:text-[16.5px]
                prose-a:text-[#B8965A] prose-a:no-underline hover:prose-a:underline prose-a:font-normal
                prose-strong:text-stone-900 prose-strong:font-semibold prose-em:text-stone-600
                prose-blockquote:border-[#B8965A] prose-blockquote:text-stone-600 prose-blockquote:not-italic prose-blockquote:font-serif prose-blockquote:text-xl prose-blockquote:pl-6
                prose-li:text-stone-700 prose-li:text-[16.5px]
                prose-img:w-full
                prose-hr:border-stone-200
                prose-ul:list-disc prose-ol:list-decimal
                preview-article-content-styles"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(processedContent) }}
            />

            {definitions.length > 0 && (
              <section className="mt-16 pt-10 border-t border-stone-200">
                <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3" style={{ fontFamily: "'Playfair Display', serif" }}>
                  <BookOpen size={20} className="text-[#B8965A]" /> Definisjoner
                </h2>
                <div className="space-y-4">
                  {definitions.map((def: any, i: number) => (
                    <div key={i} className="border-b border-stone-100 pb-4 last:border-0">
                      <dt className="font-semibold text-stone-900 mb-1 text-[15px]">{def.term}</dt>
                      <dd className="text-stone-500 text-sm leading-relaxed">{def.definition}</dd>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {faqSchema.length > 0 && (
              <section className="mt-16 pt-10 border-t border-stone-200">
                <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3" style={{ fontFamily: "'Playfair Display', serif" }}>
                  <MessageSquare size={20} className="text-[#B8965A]" /> Vanlige spørsmål
                </h2>
                <div className="space-y-0">
                  {faqSchema.map((faq: any, i: number) => (
                    <details key={i} className="group border-b border-stone-100 last:border-0">
                      <summary className="cursor-pointer py-5 text-stone-900 font-medium text-[15px] flex items-center justify-between hover:text-[#B8965A] transition-colors">
                        {faq.question}
                        <ChevronRight size={15} className="text-stone-400 transition-transform group-open:rotate-90 shrink-0 ml-4" />
                      </summary>
                      <div className="pb-5 text-stone-600 text-sm leading-relaxed">{faq.answer}</div>
                    </details>
                  ))}
                </div>
              </section>
            )}

            {citations.length > 0 && (
              <section className="mt-16 pt-10 border-t border-stone-200">
                <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3" style={{ fontFamily: "'Playfair Display', serif" }}>
                  <Quote size={20} className="text-[#B8965A]" /> Kilder og referanser
                </h2>
                <ol className="space-y-3 list-decimal list-inside">
                  {citations.map((cite: any, i: number) => (
                    <li key={i} className="text-stone-500 text-sm leading-relaxed">
                      <a href={cite.url} target="_blank" rel="noopener noreferrer" className="text-[#B8965A] hover:underline">
                        {cite.title}
                      </a>
                      {cite.publisher && (
                        <span className="text-stone-400"> — {cite.publisher}</span>
                      )}
                      <ExternalLink size={11} className="inline ml-1 text-stone-400" />
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ArticlePreview({ content, slug, status }: { content: string; slug?: string | null; status?: string }) {
  let parsed;
  try { parsed = JSON.parse(content); } catch { return null; }
  const [showFull, setShowFull] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-medium text-stone-500 uppercase tracking-wide">Generert artikkel</p>
        <div className="flex items-center gap-2">
          {status === "published" && slug ? (
            <a
              href={`/${slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-blue-600 hover:text-blue-800 transition-colors flex items-center gap-1"
              data-testid="button-preview-published"
            >
              <ExternalLink size={11} />
              Forhåndsvis på nettside
            </a>
          ) : (status === "written" || status === "published") ? (
            <button
              onClick={() => setShowPreviewModal(true)}
              className="text-xs text-blue-600 hover:text-blue-800 transition-colors flex items-center gap-1"
              data-testid="button-preview-article"
            >
              <Eye size={11} />
              Forhåndsvis på nettside
            </button>
          ) : null}
          <button onClick={() => setShowFull(!showFull)} className="text-xs text-stone-500 hover:text-stone-700 transition-colors">
            {showFull ? "Skjul" : "Vis innhold"}
          </button>
        </div>
      </div>
      {showPreviewModal && (
        <ArticlePreviewModal content={content} onClose={() => setShowPreviewModal(false)} />
      )}
      <div className="border border-stone-200 p-3">
        <p className="text-sm font-medium text-stone-800">{parsed.title}</p>
        <p className="text-xs text-stone-500 mt-1">{parsed.metaDescription}</p>

        {parsed.shortAnswer && (
          <div className="mt-2 p-2.5 bg-amber-50 border-l-2 border-amber-400">
            <div className="flex items-center gap-1.5 mb-1">
              <Quote size={10} className="text-amber-600" />
              <span className="text-[10px] font-semibold text-amber-700 uppercase tracking-wider">Kort svar (LLM-optimalisert)</span>
            </div>
            <p className="text-xs text-stone-700 leading-relaxed">{parsed.shortAnswer}</p>
          </div>
        )}

        {parsed.definitions && parsed.definitions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {parsed.definitions.map((d: any, i: number) => (
              <span key={i} className="text-[10px] bg-purple-50 text-purple-700 px-2 py-0.5 font-medium">{d.term}</span>
            ))}
          </div>
        )}

        {parsed.howToSteps && parsed.howToSteps.length > 0 && (
          <div className="mt-2 flex items-center gap-1.5 text-[10px] text-green-700 bg-green-50 px-2 py-1 w-fit">
            <List size={10} />
            <span className="font-medium">HowTo-schema: {parsed.howToSteps.length} steg</span>
          </div>
        )}

        {parsed.citations && parsed.citations.length > 0 && (
          <div className="mt-2 flex items-center gap-1.5 text-[10px] text-blue-700 bg-blue-50 px-2 py-1 w-fit">
            <BookOpenCheck size={10} />
            <span className="font-medium">{parsed.citations.length} kildehenvisninger</span>
          </div>
        )}

        {parsed.keywords && (
          <div className="flex flex-wrap gap-1 mt-2">
            {parsed.keywords.split(",").map((kw: string, i: number) => (
              <span key={i} className="text-xs bg-stone-100 text-stone-600 px-2 py-0.5">{kw.trim()}</span>
            ))}
          </div>
        )}
        {showFull && (
          <div
            className="mt-3 pt-3 border-t border-stone-200 prose prose-lg max-w-none text-stone-700"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(parsed.content) }}
          />
        )}
      </div>
    </div>
  );
}

function CalendarView({
  proposals,
  allProposals,
  calendarMonth,
  setCalendarMonth,
  setDetailProposal,
  getNextAction,
  settings,
  toggleAutoPublishMutation,
  runFullPipelineMutation,
  categories,
}: {
  proposals: ContentProposal[];
  allProposals: ContentProposal[];
  calendarMonth: Date;
  setCalendarMonth: (d: Date) => void;
  setDetailProposal: (p: ContentProposal | null) => void;
  getNextAction: (p: ContentProposal) => any;
  settings?: PipelineSettings;
  toggleAutoPublishMutation: any;
  runFullPipelineMutation: any;
  categories: Category[];
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startPad = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1;
  const totalDays = lastDay.getDate();

  const [quickAddDate, setQuickAddDate] = useState<string | null>(null);
  const [quickAddKeyword, setQuickAddKeyword] = useState("");
  const [quickAddTitle, setQuickAddTitle] = useState("");
  const [quickAddCategory, setQuickAddCategory] = useState("");
  const [quickAddLength, setQuickAddLength] = useState("medium");
  const [quickAddIntent, setQuickAddIntent] = useState("");
  const [quickAddRunFull, setQuickAddRunFull] = useState(false);

  const { data: quickSuggestions = [] } = useQuery<any[]>({
    queryKey: ["quick-suggestions"],
    queryFn: () => apiRequest<any[]>("/api/admin/pipeline/quick-suggestions"),
    enabled: !!quickAddDate,
    staleTime: 60000,
  });

  const resetQuickAdd = () => {
    setQuickAddDate(null);
    setQuickAddKeyword("");
    setQuickAddTitle("");
    setQuickAddCategory("");
    setQuickAddLength("medium");
    setQuickAddIntent("");
    setQuickAddRunFull(false);
  };

  const createProposalMutation = useMutation({
    mutationFn: async (data: { keyword: string; title: string; scheduledDate: string; categoryId?: string; articleLength?: string; searchIntent?: string }) => {
      const proposal = await apiRequest<any>("/api/admin/pipeline/proposals", {
        method: "POST",
        body: JSON.stringify(data),
      });
      return proposal;
    },
    onSuccess: async (proposal: any) => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["quick-suggestions"] });
      const shouldRunFull = quickAddRunFull;
      resetQuickAdd();
      if (shouldRunFull && proposal?.id) {
        toast({ title: "Forslag opprettet — starter pipeline...", description: "Kjører hele løpet automatisk" });
        try {
          await apiRequest(`/api/admin/pipeline/proposals/${proposal.id}/run-full`, {
            method: "POST",
            body: JSON.stringify({ autoPublish: settings?.autoPublish }),
          });
          queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
          queryClient.invalidateQueries({ queryKey: ["articles"] });
          toast({ title: "Pipeline fullført", description: "Artikkelen er ferdig generert" });
        } catch (e: any) {
          toast({ title: "Forslaget ble opprettet, men pipeline feilet", description: e.message || "Prøv å kjøre pipeline manuelt", variant: "destructive" });
        }
      } else {
        toast({ title: "Forslag opprettet", description: "Nytt innholdsforslag lagt til i kalenderen" });
      }
    },
    onError: (err: any) => {
      toast({ title: err.message || "Kunne ikke opprette forslag", variant: "destructive" });
    },
  });

  const scheduledProposals = allProposals.filter(p => p.scheduledDate);
  const getProposalsForDay = (day: number) => {
    const date = new Date(year, month, day);
    return scheduledProposals.filter(p => {
      const sd = new Date(p.scheduledDate!);
      return sd.getFullYear() === date.getFullYear() && sd.getMonth() === date.getMonth() && sd.getDate() === date.getDate();
    });
  };

  const today = new Date();
  const upcomingItems = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const weekLater = new Date(now);
    weekLater.setDate(weekLater.getDate() + 7);
    return scheduledProposals
      .filter(p => {
        const sd = new Date(p.scheduledDate!);
        sd.setHours(0, 0, 0, 0);
        return sd >= now && sd <= weekLater && p.status !== "rejected";
      })
      .sort((a, b) => new Date(a.scheduledDate!).getTime() - new Date(b.scheduledDate!).getTime());
  }, [scheduledProposals]);

  const monthNames = ["Januar", "Februar", "Mars", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Desember"];
  const dayNames = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];

  const handleQuickAdd = () => {
    if (!quickAddKeyword.trim() || !quickAddTitle.trim() || !quickAddDate) return;
    createProposalMutation.mutate({
      keyword: quickAddKeyword.trim(),
      title: quickAddTitle.trim(),
      scheduledDate: quickAddDate,
      ...(quickAddCategory && { categoryId: quickAddCategory }),
      ...(quickAddLength && { articleLength: quickAddLength }),
      ...(quickAddIntent && { searchIntent: quickAddIntent }),
    });
  };

  const handleSelectSuggestion = (s: any) => {
    setQuickAddKeyword(s.keyword);
    setQuickAddTitle(s.keyword.charAt(0).toUpperCase() + s.keyword.slice(1));
    if (s.categoryId) setQuickAddCategory(s.categoryId);
    if (s.searchIntent) setQuickAddIntent(s.searchIntent);
  };

  return (
    <div className="border-t border-stone-200 pt-5">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-lg font-bold text-stone-900">{monthNames[month]} {year}</h3>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3 text-[10px]">
            {PIPELINE_STEPS.map(step => {
              const config = STATUS_CONFIG[step];
              return (
                <div key={step} className="flex items-center gap-1">
                  <div className={`w-2 h-2 rounded-full ${config.dot}`} />
                  <span className="text-stone-500">{config.label}</span>
                </div>
              );
            })}
          </div>
          <div className="flex border border-stone-200 divide-x divide-stone-200">
            <button className="px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50 transition-colors" onClick={() => setCalendarMonth(new Date(year, month - 1, 1))} data-testid="button-calendar-prev">&larr;</button>
            <button className="px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50 transition-colors" onClick={() => setCalendarMonth(new Date())} data-testid="button-calendar-today">I dag</button>
            <button className="px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50 transition-colors" onClick={() => setCalendarMonth(new Date(year, month + 1, 1))} data-testid="button-calendar-next">&rarr;</button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between mb-5 px-3 py-2.5 bg-stone-50 border border-stone-200">
        <div className="flex items-center gap-3">
          <button
            onClick={() => toggleAutoPublishMutation.mutate(!settings?.autoPublish)}
            disabled={toggleAutoPublishMutation.isPending}
            className="flex items-center gap-2 text-sm"
            data-testid="button-toggle-autopublish"
          >
            {settings?.autoPublish ? (
              <ToggleRight size={20} className="text-emerald-600" />
            ) : (
              <ToggleLeft size={20} className="text-stone-400" />
            )}
            <span className={`font-medium ${settings?.autoPublish ? "text-emerald-700" : "text-stone-500"}`}>
              Autopublisering
            </span>
          </button>
          <span className="text-[11px] text-stone-500">
            {settings?.autoPublish
              ? "Artikler publiseres automatisk på planlagt dato"
              : "Artikler forblir som utkast etter generering"}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-stone-500">
          <Settings size={12} />
          <span>Generering {settings?.daysBeforePublish ?? 3} dager før publisering</span>
        </div>
      </div>

      <div className="grid grid-cols-7 border border-stone-200">
        {dayNames.map(d => (
          <div key={d} className="text-center text-xs font-medium text-stone-500 uppercase tracking-wide py-2 border-b border-stone-200 bg-stone-50">{d}</div>
        ))}
        {Array.from({ length: startPad }).map((_, i) => (
          <div key={`pad-${i}`} className="h-28 bg-stone-50/50 border-b border-r border-stone-200" />
        ))}
        {Array.from({ length: totalDays }).map((_, i) => {
          const day = i + 1;
          const dayProposals = getProposalsForDay(day);
          const isToday = today.toDateString() === new Date(year, month, day).toDateString();
          const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

          return (
            <div
              key={day}
              className={`h-28 border-b border-r border-stone-200 p-1.5 overflow-hidden group relative ${isToday ? "bg-amber-50/60 border-l-[3px] border-l-[#B8965A]" : "bg-white"}`}
              data-testid={`calendar-day-${dateStr}`}
            >
              <div className="flex items-center justify-between mb-1">
                <div className={`text-xs font-medium ${isToday ? "text-[#B8965A] font-bold" : "text-stone-500"}`}>
                  {day}
                  {isToday && <span className="ml-1 text-[9px] font-semibold uppercase tracking-wider">i dag</span>}
                </div>
                {dayProposals.length === 0 && (
                  <button
                    onClick={() => setQuickAddDate(dateStr)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 text-stone-400 hover:text-stone-700"
                    data-testid={`button-quickadd-${dateStr}`}
                    title="Legg til innhold"
                  >
                    <Plus size={12} />
                  </button>
                )}
              </div>
              <div className="space-y-0.5">
                {dayProposals.slice(0, 2).map(p => {
                  const config = STATUS_CONFIG[p.status] || STATUS_CONFIG.suggested;
                  const StatusIcon = config.icon;
                  return (
                    <button
                      key={p.id}
                      onClick={() => setDetailProposal(p)}
                      className={`w-full text-left text-[10px] leading-tight px-1 py-0.5 truncate flex items-center gap-1 ${config.bg} ${config.color} hover:opacity-80 transition-opacity cursor-pointer`}
                      title={`${config.label}: ${p.title}`}
                      data-testid={`calendar-item-${p.id}`}
                    >
                      <StatusIcon size={9} className="shrink-0" />
                      <span className="truncate">{p.title}</span>
                    </button>
                  );
                })}
                {dayProposals.length > 2 && (
                  <div className="text-[10px] text-stone-500 pl-1">+{dayProposals.length - 2} til</div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {quickAddDate && (
        <Dialog open onOpenChange={() => setQuickAddDate(null)}>
          <DialogContent className="max-w-2xl rounded-none p-0 gap-0">
            <DialogHeader className="px-6 pt-5 pb-3 bg-[#1C1C1C]">
              <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
                <Calendar size={16} className="text-[#D4AF37]" />
                Planlegg innhold — {new Date(quickAddDate + "T12:00:00").toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long" })}
              </DialogTitle>
            </DialogHeader>

            {quickSuggestions.length > 0 && !quickAddKeyword && (
              <div className="px-6 py-4 border-b border-stone-200 bg-amber-50/50">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                  <Sparkles size={11} className="text-[#D4AF37]" />
                  Foreslåtte emner med størst potensial
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {quickSuggestions.map((s: any) => (
                    <button
                      key={s.id}
                      onClick={() => handleSelectSuggestion(s)}
                      className="text-left px-3 py-2.5 border border-stone-200 bg-white hover:border-[#D4AF37] hover:bg-amber-50/30 transition-all group"
                      data-testid={`button-suggestion-${s.id}`}
                    >
                      <p className="text-sm font-medium text-stone-900 group-hover:text-[#B8965A] transition-colors truncate">{s.keyword}</p>
                      <div className="flex items-center gap-3 mt-1">
                        {s.searchVolume && (
                          <span className="text-[10px] text-stone-500 flex items-center gap-0.5">
                            <BarChart3 size={9} /> {formatVolume(s.searchVolume)}/mnd
                          </span>
                        )}
                        {s.difficulty !== null && s.difficulty !== undefined && (
                          <span className={`text-[10px] font-medium ${s.difficulty <= 30 ? "text-green-600" : s.difficulty <= 60 ? "text-amber-600" : "text-red-600"}`}>
                            KD: {s.difficulty}
                          </span>
                        )}
                        {s.searchIntent && (
                          <span className="text-[10px] text-stone-400 capitalize">{s.searchIntent}</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="px-6 py-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">Søkeord *</label>
                  <Input
                    value={quickAddKeyword}
                    onChange={(e) => setQuickAddKeyword(e.target.value)}
                    placeholder="f.eks. betakaroten fordeler"
                    className="rounded-none border-stone-200"
                    data-testid="input-quickadd-keyword"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">Tittel *</label>
                  <Input
                    value={quickAddTitle}
                    onChange={(e) => setQuickAddTitle(e.target.value)}
                    placeholder="f.eks. Alt du trenger å vite om betakaroten"
                    className="rounded-none border-stone-200"
                    data-testid="input-quickadd-title"
                    onKeyDown={(e) => e.key === "Enter" && handleQuickAdd()}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">Kategori</label>
                  <Select value={quickAddCategory} onValueChange={setQuickAddCategory}>
                    <SelectTrigger className="rounded-none border-stone-200 h-9 text-sm" data-testid="select-quickadd-category">
                      <SelectValue placeholder="Velg kategori" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map(c => (
                        <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">Lengde</label>
                  <Select value={quickAddLength} onValueChange={setQuickAddLength}>
                    <SelectTrigger className="rounded-none border-stone-200 h-9 text-sm" data-testid="select-quickadd-length">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="short">Kort (800–1 200 ord)</SelectItem>
                      <SelectItem value="medium">Medium (1 500–2 000 ord)</SelectItem>
                      <SelectItem value="long">Lang (2 500–3 500 ord)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider block mb-1.5">Søkeintensjon</label>
                  <Select value={quickAddIntent} onValueChange={setQuickAddIntent}>
                    <SelectTrigger className="rounded-none border-stone-200 h-9 text-sm" data-testid="select-quickadd-intent">
                      <SelectValue placeholder="Velg type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="informational">Informasjonell</SelectItem>
                      <SelectItem value="commercial">Kommersiell</SelectItem>
                      <SelectItem value="transactional">Transaksjonell</SelectItem>
                      <SelectItem value="navigational">Navigasjonell</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="px-6 py-3 border-t border-stone-200 flex items-center justify-between">
              <button
                onClick={() => setQuickAddRunFull(!quickAddRunFull)}
                className="flex items-center gap-2 text-sm"
                data-testid="button-quickadd-runfull-toggle"
              >
                {quickAddRunFull ? (
                  <ToggleRight size={20} className="text-[#D4AF37]" />
                ) : (
                  <ToggleLeft size={20} className="text-stone-400" />
                )}
                <span className={`font-medium ${quickAddRunFull ? "text-[#D4AF37]" : "text-stone-500"}`}>
                  Kjør hele løpet automatisk
                </span>
              </button>
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={() => setQuickAddDate(null)} className="rounded-none h-8 text-xs">
                  Avbryt
                </Button>
                <Button
                  onClick={handleQuickAdd}
                  disabled={!quickAddKeyword.trim() || !quickAddTitle.trim() || createProposalMutation.isPending}
                  className={`rounded-none h-8 text-xs text-white ${quickAddRunFull ? "bg-[#D4AF37] hover:bg-[#C4A030]" : "bg-stone-900 hover:bg-stone-800"}`}
                  data-testid="button-quickadd-submit"
                >
                  {createProposalMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : quickAddRunFull ? <Rocket size={12} className="mr-1" /> : <Plus size={12} className="mr-1" />}
                  {quickAddRunFull ? "Opprett og kjør pipeline" : "Opprett forslag"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {upcomingItems.length > 0 && (
        <div className="mt-6 border border-stone-200 bg-white">
          <div className="px-5 py-3 border-b border-stone-200 bg-stone-50">
            <h4 className="text-sm font-bold text-stone-900 flex items-center gap-2">
              <Calendar size={14} className="text-[#B8965A]" />
              Kommende innhold (neste 7 dager)
            </h4>
          </div>
          <div className="divide-y divide-stone-100">
            {upcomingItems.map(p => {
              const config = STATUS_CONFIG[p.status] || STATUS_CONFIG.suggested;
              const StatusIcon = config.icon;
              const nextAction = getNextAction(p);
              const scheduledDate = new Date(p.scheduledDate!);
              const daysUntil = Math.ceil((scheduledDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
              return (
                <div key={p.id} className="px-5 py-3 flex items-center gap-4 hover:bg-stone-50/50 transition-colors" data-testid={`upcoming-item-${p.id}`}>
                  <div className="text-center shrink-0 w-12">
                    <div className="text-xs font-bold text-stone-900">{scheduledDate.getDate()}</div>
                    <div className="text-[10px] text-stone-500">{monthNames[scheduledDate.getMonth()]?.slice(0, 3)}</div>
                  </div>
                  <div className={`w-1 h-8 shrink-0 ${config.dot}`} />
                  <button
                    className="flex-1 text-left min-w-0"
                    onClick={() => setDetailProposal(p)}
                    data-testid={`button-upcoming-detail-${p.id}`}
                  >
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 ${config.bg} ${config.color}`}>
                        <StatusIcon size={9} />
                        {config.label}
                      </span>
                      {daysUntil === 0 && <span className="text-[10px] font-semibold text-[#B8965A]">I dag</span>}
                      {daysUntil === 1 && <span className="text-[10px] font-medium text-stone-500">I morgen</span>}
                      {daysUntil > 1 && <span className="text-[10px] text-stone-500">Om {daysUntil} dager</span>}
                    </div>
                    <p className="text-sm font-medium text-stone-900 truncate">{p.title}</p>
                    <p className="text-xs text-stone-500 truncate">{p.keyword}</p>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {p.status !== "published" && p.status !== "rejected" && (
                      <Button
                        size="sm"
                        onClick={() => runFullPipelineMutation.mutate({ id: p.id, autoPublish: true })}
                        disabled={runFullPipelineMutation.isPending}
                        className="bg-[#D4AF37] hover:bg-[#C4A030] text-white text-xs h-7 rounded-none"
                        data-testid={`button-upcoming-runfull-${p.id}`}
                      >
                        {runFullPipelineMutation.isPending ? <RefreshCw size={11} className="animate-spin mr-1" /> : <Rocket size={11} className="mr-1" />}
                        Kjør hele løpet
                      </Button>
                    )}
                    {nextAction && (
                      <Button
                        size="sm"
                        onClick={nextAction.action}
                        disabled={nextAction.loading}
                        className="bg-stone-900 hover:bg-stone-800 text-white text-xs h-7 rounded-none"
                        data-testid={`button-upcoming-action-${p.id}`}
                      >
                        {nextAction.loading ? <RefreshCw size={11} className="animate-spin mr-1" /> : <nextAction.icon size={11} className="mr-1" />}
                        {nextAction.label}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}


const GOAL_OPTIONS = [
  { value: "informasjon", label: "Informasjon", desc: "Utdanne leseren" },
  { value: "konvertering", label: "Konvertering", desc: "Drive salg/bestillinger" },
  { value: "merkevare", label: "Merkevarebygging", desc: "Styrke merkevaren" },
  { value: "trafikk", label: "Trafikk", desc: "Tiltrekke organisk trafikk" },
  { value: "lenkebygging", label: "Lenkebygging", desc: "Tiltrekke backlinks" },
];

const intentLabels: Record<string, { label: string; desc: string; short: string }> = {
  informational: { label: "Informasjonell", desc: "Brukeren søker kunnskap", short: "Info" },
  commercial: { label: "Kommersiell", desc: "Brukeren undersøker før kjøp", short: "Komm." },
  transactional: { label: "Transaksjonell", desc: "Brukeren er klar til å handle", short: "Trans." },
  navigational: { label: "Navigasjonell", desc: "Brukeren leter etter en spesifikk side", short: "Nav." },
};

function DifficultyBadge({ value }: { value: number }) {
  const color = value <= 30 ? "text-green-700 bg-green-50" : value <= 60 ? "text-amber-700 bg-amber-50" : "text-red-700 bg-red-50";
  const label = value <= 30 ? "Lett" : value <= 60 ? "Middels" : "Vanskelig";
  return <span className={`text-[10px] font-semibold px-1.5 py-0.5 ${color}`} data-testid="badge-kd">{value} — {label}</span>;
}

function formatVolume(v: number): string {
  if (v >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
  return v.toString();
}

function ProposalDetailDialog({
  proposal,
  onClose,
  categories,
  getNextAction,
  publishMutation,
  articleSlugMap,
  runFullPipelineMutation,
}: {
  proposal: ContentProposal;
  onClose: () => void;
  categories: Category[];
  getNextAction: (p: ContentProposal) => any;
  publishMutation: any;
  articleSlugMap: Map<string, string>;
  runFullPipelineMutation?: any;
}) {
  const queryClient = useQueryClient();
  const nextAction = getNextAction(proposal);
  const matchedCategory = categories.find(c => c.id === proposal.categoryId);
  const [editorialNote, setEditorialNote] = useState(proposal.editorialNotes || "");
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [selectedGoals, setSelectedGoals] = useState<string[]>(() => {
    try { return proposal.contentGoals ? JSON.parse(proposal.contentGoals) : []; } catch { return []; }
  });

  const articleSlug = proposal.articleId ? articleSlugMap.get(proposal.articleId) : null;

  let outline: any = null;
  let article: any = null;
  let internalLinks: any[] = [];
  let externalLinks: any[] = [];
  try { if (proposal.outline) outline = JSON.parse(proposal.outline); } catch {}
  try { if (proposal.generatedContent) article = JSON.parse(proposal.generatedContent); } catch {}
  try { if (proposal.internalLinks) internalLinks = JSON.parse(proposal.internalLinks); } catch {}
  try { if (proposal.externalLinks) externalLinks = JSON.parse(proposal.externalLinks); } catch {}

  const lengthLabels: Record<string, string> = { short: "Kort", medium: "Medium", long: "Lang" };
  const lengthWords: Record<string, string> = { short: "800–1 200", medium: "1 500–2 000", long: "2 500–3 500" };

  const currentStepIndex = PIPELINE_STEPS.indexOf(proposal.status);
  const headingCount = outline?.outline?.length || 0;
  const imageCount = proposal.plannedImageCount || outline?.plannedImageCount || null;

  const keywords = proposal.keyword.split(/[,]+/).map(k => k.trim()).filter(k => k.length > 0);

  const saveNotesMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/admin/pipeline/proposals/${proposal.id}`, {
        method: "PUT",
        body: JSON.stringify({
          editorialNotes: editorialNote,
          contentGoals: JSON.stringify(selectedGoals),
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
      setShowNoteInput(false);
    },
  });

  const enrichMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/admin/pipeline/proposals/${proposal.id}/enrich-keywords`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const toggleGoal = (goal: string) => {
    setSelectedGoals(prev => prev.includes(goal) ? prev.filter(g => g !== goal) : [...prev, goal]);
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] p-0 gap-0 overflow-hidden rounded-none">
        <div className="bg-[#1C1C1C] text-white px-8 pt-5 pb-4">
          <DialogHeader className="p-0">
            <DialogTitle className="text-lg font-bold text-white leading-snug pr-8">{proposal.title}</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-1 mt-4">
            {PIPELINE_STEPS.map((step, i) => {
              const stepConfig = STATUS_CONFIG[step];
              const isComplete = currentStepIndex >= i;
              const isCurrent = step === proposal.status;
              return (
                <div key={step} className="flex items-center">
                  <div className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium ${isCurrent ? `${stepConfig.bg} ${stepConfig.color}` : isComplete ? "bg-white/10 text-white/70" : "bg-white/5 text-white/25"}`}>
                    <stepConfig.icon size={11} />
                    {stepConfig.label}
                  </div>
                  {i < PIPELINE_STEPS.length - 1 && <ChevronRight size={10} className="text-white/15 mx-2" />}
                </div>
              );
            })}
          </div>
        </div>

        <div className="overflow-y-auto bg-white" style={{ maxHeight: "calc(90vh - 180px)" }}>

          <div className="border-b border-stone-200">
            <div className="px-8 py-4">
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Søkeord</p>
              <div className="flex flex-wrap items-center gap-2">
                {keywords.map((kw, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5 bg-stone-100 text-stone-800 text-sm font-medium px-2.5 py-1 border border-stone-200">{kw}</span>
                ))}
              </div>

              {(proposal.keywordVolume !== null || proposal.keywordDifficulty !== null) && (
                <div className="flex items-center gap-6 mt-3 text-sm">
                  {proposal.keywordVolume !== null && (
                    <div className="flex items-center gap-1.5">
                      <BarChart3 size={13} className="text-stone-500" />
                      <span className="text-stone-500">Volum:</span>
                      <span className="font-semibold text-stone-900">{formatVolume(proposal.keywordVolume)}/mnd</span>
                    </div>
                  )}
                  {proposal.keywordDifficulty !== null && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-stone-500">Vanskelighetsgrad:</span>
                      <DifficultyBadge value={proposal.keywordDifficulty} />
                    </div>
                  )}
                  {proposal.keywordCpc && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-stone-500">CPC:</span>
                      <span className="font-medium text-stone-700">${parseFloat(proposal.keywordCpc).toFixed(2)}</span>
                    </div>
                  )}
                  {proposal.keywordCompetition && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-stone-500">Konkurranse:</span>
                      <span className="font-medium text-stone-700 capitalize">{proposal.keywordCompetition.toLowerCase()}</span>
                    </div>
                  )}
                </div>
              )}

              {proposal.keywordVolume === null && proposal.keywordDifficulty === null && (
                <button
                  onClick={() => enrichMutation.mutate()}
                  disabled={enrichMutation.isPending}
                  className="mt-2 text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1"
                  data-testid="button-enrich-keywords"
                >
                  {enrichMutation.isPending ? <RefreshCw size={11} className="animate-spin" /> : <Search size={11} />}
                  {enrichMutation.isPending ? "Henter data..." : "Hent søkedata fra DataForSEO"}
                </button>
              )}
            </div>
          </div>

          <div className="border-b border-stone-200">
            <div className="px-8 py-4 grid grid-cols-3 sm:grid-cols-6 gap-4">
              <div>
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Lengde</p>
                <p className="text-sm font-medium text-stone-900 mt-1">{lengthLabels[proposal.articleLength || "medium"] || "Medium"}</p>
                <p className="text-[11px] text-stone-500">{lengthWords[proposal.articleLength || "medium"] || "1 500–2 000"} ord</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Bilder</p>
                <p className="text-sm font-medium text-stone-900 mt-1">{imageCount ?? "—"}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Søkeintensjon</p>
                <p className="text-sm font-medium text-stone-900 mt-1">
                  {proposal.searchIntent ? (intentLabels[proposal.searchIntent]?.label || proposal.searchIntent) : "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Målgruppe</p>
                <p className="text-sm text-stone-700 mt-1">{proposal.targetAudience || "Standard"}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Tone</p>
                <p className="text-sm text-stone-700 mt-1 capitalize">{proposal.tone || "Informativ"}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Kategori</p>
                <p className="text-sm text-stone-700 mt-1">{matchedCategory?.name || "—"}</p>
              </div>
            </div>
          </div>

          <div className="px-8 py-5 space-y-6">

            <div>
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Innholdsmål</p>
              <div className="flex flex-wrap gap-2">
                {GOAL_OPTIONS.map(g => {
                  const isSelected = selectedGoals.includes(g.value);
                  return (
                    <button
                      key={g.value}
                      onClick={() => toggleGoal(g.value)}
                      className={`text-xs px-3 py-1.5 border transition-colors ${isSelected ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200 hover:border-stone-400"}`}
                      data-testid={`button-goal-${g.value}`}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
              {selectedGoals.length > 0 && (
                <p className="text-xs text-stone-500 mt-1.5">
                  {selectedGoals.map(g => GOAL_OPTIONS.find(o => o.value === g)?.desc).filter(Boolean).join(" · ")}
                </p>
              )}
            </div>

            <div className="border-t border-stone-200 pt-5">
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1.5">
                  <MessageSquare size={11} />
                  Redaksjonelle kommentarer
                </p>
                {!showNoteInput && (
                  <button onClick={() => setShowNoteInput(true)} className="text-xs text-blue-600 hover:text-blue-800">
                    {editorialNote ? "Rediger" : "Legg til kommentar"}
                  </button>
                )}
              </div>
              {showNoteInput ? (
                <div>
                  <Textarea
                    value={editorialNote}
                    onChange={(e) => setEditorialNote(e.target.value)}
                    placeholder="Skriv instruksjoner til AI-en, f.eks. 'Legg til en seksjon om bivirkninger' eller 'Mer kommersiell vinkling'..."
                    className="rounded-none border-stone-200 text-sm min-h-[80px] resize-none"
                    data-testid="input-editorial-notes"
                  />
                  <div className="flex gap-2 mt-2">
                    <Button
                      size="sm"
                      className="bg-stone-900 hover:bg-stone-800 text-white rounded-none h-7 text-xs px-3"
                      onClick={() => saveNotesMutation.mutate()}
                      disabled={saveNotesMutation.isPending}
                    >
                      {saveNotesMutation.isPending ? <RefreshCw size={11} className="animate-spin mr-1" /> : <Save size={11} className="mr-1" />}
                      Lagre
                    </Button>
                    <Button size="sm" variant="ghost" className="rounded-none h-7 text-xs px-3" onClick={() => { setShowNoteInput(false); setEditorialNote(proposal.editorialNotes || ""); }}>
                      Avbryt
                    </Button>
                  </div>
                </div>
              ) : editorialNote ? (
                <div className="bg-amber-50 border-l-2 border-amber-400 px-4 py-2.5">
                  <p className="text-sm text-stone-700 leading-relaxed">{editorialNote}</p>
                </div>
              ) : (
                <p className="text-xs text-stone-500 italic">Ingen kommentarer — AI-en følger standardoppsettet</p>
              )}
            </div>

            {proposal.contentGoal && (
              <div className="border-t border-stone-200 pt-5">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">AI-foreslått mål</p>
                <p className="text-sm text-stone-600 leading-relaxed">{proposal.contentGoal}</p>
              </div>
            )}

            <div className="border-t border-stone-200 pt-5">
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Begrunnelse</p>
              <p className="text-sm text-stone-600 leading-relaxed">{proposal.reasoning}</p>
            </div>

            <div className="border-t border-stone-200 pt-5">
              <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Intro-forhåndsvisning</p>
              <div className="border-l-2 border-stone-300 pl-4">
                <p className="text-sm text-stone-600 italic leading-relaxed">{proposal.introPreview}</p>
              </div>
            </div>

            {outline && (
              <div className="border-t border-stone-200 pt-5">
                <div className="flex items-center justify-between mb-4">
                  <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">Artikkelstruktur</p>
                  <span className="text-[11px] text-stone-500">
                    {headingCount} seksjoner · {outline.estimatedWordCount || "—"} ord{imageCount ? ` · ${imageCount} bilder` : ""}
                  </span>
                </div>

                <div className="mb-4">
                  <p className="text-[10px] text-stone-500 uppercase tracking-wider mb-0.5">SEO-tittel</p>
                  <p className="text-sm font-semibold text-stone-900">{outline.metaTitle}</p>
                  {outline.metaTitle && <p className="text-[10px] text-stone-500">{outline.metaTitle.length}/60 tegn</p>}
                </div>

                <div className="mb-4">
                  <p className="text-[10px] text-stone-500 uppercase tracking-wider mb-0.5">Meta-beskrivelse</p>
                  <p className="text-sm text-stone-600 leading-relaxed">{outline.metaDescription}</p>
                  {outline.metaDescription && <p className="text-[10px] text-stone-500">{outline.metaDescription.length}/160 tegn</p>}
                </div>

                <div className="border-t border-stone-100 pt-4">
                  <p className="text-[10px] text-stone-500 uppercase tracking-wider mb-3">Innholdsfortegnelse</p>
                  <div className="space-y-1.5">
                    {outline.outline?.map((item: any, i: number) => (
                      <div key={i} className={`flex items-start gap-2 ${item.type === "h3" ? "ml-5" : ""}`}>
                        <span className={`shrink-0 mt-0.5 text-[9px] font-bold font-mono w-6 h-4 flex items-center justify-center ${item.type === "h3" ? "bg-stone-100 text-stone-500" : "bg-stone-900 text-white"}`}>
                          {item.type?.toUpperCase() || "H2"}
                        </span>
                        <div>
                          <span className={`text-sm ${item.type === "h3" ? "text-stone-500" : "font-medium text-stone-800"}`}>{item.heading}</span>
                          {item.description && <p className="text-xs text-stone-500 mt-0.5">{item.description}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {outline.faqItems && outline.faqItems.length > 0 && (
                  <div className="border-t border-stone-100 mt-4 pt-4">
                    <p className="text-[10px] text-stone-500 uppercase tracking-wider mb-3">FAQ ({outline.faqItems.length})</p>
                    <div className="space-y-3">
                      {outline.faqItems.map((faq: any, i: number) => (
                        <div key={i}>
                          <p className="text-sm font-medium text-stone-800">{faq.question}</p>
                          <p className="text-sm text-stone-500 mt-0.5 leading-relaxed">{faq.answer}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {(internalLinks.length > 0 || externalLinks.length > 0) && (
              <div className="border-t border-stone-200 pt-5">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">Lenkeplan</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {internalLinks.length > 0 && (
                    <div>
                      <p className="text-[10px] text-stone-500 uppercase tracking-wider mb-2 flex items-center gap-1">
                        <Link2 size={10} /> Interne ({internalLinks.length})
                      </p>
                      <div className="space-y-1">
                        {internalLinks.map((link: any, i: number) => {
                          const slug = typeof link === "string" ? link : link.slug;
                          const anchor = typeof link === "string" ? link : link.anchor;
                          return (
                            <div key={i} className="text-sm text-stone-600 flex items-center gap-1.5">
                              <Link2 size={10} className="text-blue-400 shrink-0" />
                              <span>{anchor || slug}</span>
                              <span className="text-stone-500 text-[10px] font-mono">{slug}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {externalLinks.length > 0 && (
                    <div>
                      <p className="text-[10px] text-stone-500 uppercase tracking-wider mb-2 flex items-center gap-1">
                        <ExternalLink size={10} /> Eksterne ({externalLinks.length})
                      </p>
                      <div className="space-y-1">
                        {externalLinks.map((link: any, i: number) => (
                          <div key={i} className="text-sm">
                            <span className="text-stone-600">{link.anchor}</span>
                            <p className="text-[10px] text-stone-500 truncate">{link.url}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {article && (
              <div className="border-t border-stone-200 pt-5">
                <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">Generert artikkel</p>

                {article.shortAnswer && (
                  <div className="mb-4 p-4 bg-amber-50 border border-amber-200">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Quote size={12} className="text-amber-600" />
                      <span className="text-[10px] font-semibold text-amber-700 uppercase tracking-wider">Kort svar (faktaboks)</span>
                    </div>
                    <p className="text-sm text-stone-800 leading-relaxed">{article.shortAnswer}</p>
                  </div>
                )}

                {article.definitions && article.definitions.length > 0 && (
                  <div className="mb-4 border border-purple-200 bg-purple-50/50 p-4">
                    <p className="text-[10px] font-semibold text-purple-700 uppercase tracking-wider mb-2">Definisjoner ({article.definitions.length})</p>
                    <div className="space-y-2">
                      {article.definitions.map((d: any, i: number) => (
                        <div key={i}>
                          <span className="text-sm font-semibold text-stone-800">{d.term}:</span>
                          <span className="text-sm text-stone-600 ml-1">{d.definition}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {article.howToSteps && article.howToSteps.length > 0 && (
                  <div className="mb-4 border border-green-200 bg-green-50/50 p-4">
                    <div className="flex items-center gap-1.5 mb-2">
                      <List size={12} className="text-green-600" />
                      <span className="text-[10px] font-semibold text-green-700 uppercase tracking-wider">HowTo-schema ({article.howToSteps.length} steg)</span>
                    </div>
                    <div className="space-y-1.5">
                      {article.howToSteps.map((step: any, i: number) => (
                        <div key={i} className="flex items-start gap-2">
                          <span className="text-xs font-bold text-green-700 bg-green-100 w-5 h-5 flex items-center justify-center shrink-0">{i + 1}</span>
                          <div>
                            <p className="text-sm font-medium text-stone-800">{step.name}</p>
                            <p className="text-xs text-stone-500">{step.text}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {article.citations && article.citations.length > 0 && (
                  <div className="mb-4 border border-blue-200 bg-blue-50/50 p-4">
                    <div className="flex items-center gap-1.5 mb-2">
                      <BookOpenCheck size={12} className="text-blue-600" />
                      <span className="text-[10px] font-semibold text-blue-700 uppercase tracking-wider">Kildehenvisninger ({article.citations.length})</span>
                    </div>
                    <div className="space-y-1.5">
                      {article.citations.map((c: any, i: number) => (
                        <div key={i} className="text-sm">
                          <span className="text-stone-800">{c.title}</span>
                          <span className="text-stone-500 ml-1">— {c.publisher}</span>
                          {c.url && <p className="text-[10px] text-blue-500 truncate">{c.url}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border border-stone-200">
                  <div className="bg-stone-50 px-6 py-4 border-b border-stone-200">
                    <h4 className="text-lg font-bold text-stone-900">{article.title}</h4>
                    <p className="text-sm text-stone-500 mt-1">{article.metaDescription}</p>
                  </div>
                  <div className="px-6 py-5">
                    <div
                      className="prose prose-stone max-w-none prose-lg prose-headings:text-stone-900 prose-headings:font-bold prose-p:text-stone-700 prose-p:leading-7 prose-li:text-stone-700"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(article.content) }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-stone-200 bg-white px-8 py-3 flex items-center gap-2">
          {proposal.status !== "published" && proposal.status !== "rejected" && runFullPipelineMutation && (
            <Button
              onClick={() => runFullPipelineMutation.mutate({ id: proposal.id, autoPublish: true })}
              disabled={runFullPipelineMutation.isPending}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-white rounded-none h-8 px-4 text-xs font-medium"
              data-testid="button-run-full-pipeline"
            >
              {runFullPipelineMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1.5" /> : <Rocket size={12} className="mr-1.5" />}
              Kjør hele løpet
            </Button>
          )}
          {nextAction && (
            <Button
              onClick={async () => {
                if ((editorialNote !== (proposal.editorialNotes || "")) || JSON.stringify(selectedGoals) !== (proposal.contentGoals || "[]")) {
                  await saveNotesMutation.mutateAsync();
                }
                nextAction.action();
              }}
              disabled={nextAction.loading}
              className="bg-stone-900 hover:bg-stone-800 text-white rounded-none h-8 px-4 text-xs font-medium"
              data-testid="button-next-action"
            >
              {nextAction.loading ? <RefreshCw size={12} className="animate-spin mr-1.5" /> : <nextAction.icon size={12} className="mr-1.5" />}
              {nextAction.label}
            </Button>
          )}
          {proposal.status === "written" && (
            <Button
              variant="outline"
              className="rounded-none h-8 px-4 text-xs border-stone-200"
              onClick={() => publishMutation.mutate({ id: proposal.id, asDraft: true })}
            >
              <Edit size={12} className="mr-1.5" /> Lagre som utkast
            </Button>
          )}
          {(proposal.status === "written" || proposal.status === "published") && proposal.generatedContent && (
            proposal.status === "published" && articleSlug ? (
              <a
                href={`/${articleSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-none h-8 px-4 text-xs font-medium border border-stone-200 bg-white text-blue-600 hover:bg-blue-50 transition-colors"
                data-testid="button-detail-preview-published"
              >
                <ExternalLink size={12} />
                Forhåndsvis på nettside
              </a>
            ) : (
              <Button
                variant="outline"
                className="rounded-none h-8 px-4 text-xs border-stone-200 text-blue-600 hover:bg-blue-50"
                onClick={() => setShowPreviewModal(true)}
                data-testid="button-detail-preview-article"
              >
                <Eye size={12} className="mr-1.5" /> Forhåndsvis på nettside
              </Button>
            )
          )}
          <Button variant="ghost" onClick={onClose} className="ml-auto rounded-none h-8 px-4 text-xs text-stone-500">
            Lukk
          </Button>
        </div>
        {showPreviewModal && proposal.generatedContent && (
          <ArticlePreviewModal content={proposal.generatedContent} onClose={() => setShowPreviewModal(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
