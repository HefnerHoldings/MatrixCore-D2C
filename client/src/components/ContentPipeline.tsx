import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles,
  Check,
  X,
  ChevronRight,
  FileText,
  Clock,
  Eye,
  Calendar,
  Settings,
  RefreshCw,
  Trash2,
  Play,
  Send,
  BookOpen,
  Lightbulb,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Save,
  Edit,
  Tag,
  ImageIcon,
  Target,
  Users,
  Palette,
  Link2,
  ExternalLink,
  Hash,
  FileBarChart,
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
  searchIntent: string | null;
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
  lastProposalGeneratedAt: string | null;
}

interface Category {
  id: string;
  name: string;
  slug: string;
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

export function ContentPipeline() {
  const queryClient = useQueryClient();
  const [activeView, setActiveView] = useState<"inbox" | "calendar" | "settings">("inbox");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailProposal, setDetailProposal] = useState<ContentProposal | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(new Date());

  const { data: allProposals = [] } = useQuery<ContentProposal[]>({
    queryKey: ["pipeline-proposals", "all"],
    queryFn: async () => {
      const res = await fetch("/api/admin/pipeline/proposals");
      if (!res.ok) throw new Error("Kunne ikke hente forslag");
      return res.json();
    },
  });

  const { data: proposals = [], isLoading } = useQuery<ContentProposal[]>({
    queryKey: ["pipeline-proposals", statusFilter],
    queryFn: async () => {
      const params = statusFilter !== "all" ? `?status=${statusFilter}` : "";
      const res = await fetch(`/api/admin/pipeline/proposals${params}`);
      if (!res.ok) throw new Error("Kunne ikke hente forslag");
      return res.json();
    },
  });

  const { data: settings } = useQuery<PipelineSettings>({
    queryKey: ["pipeline-settings"],
    queryFn: async () => {
      const res = await fetch("/api/admin/pipeline/settings");
      if (!res.ok) throw new Error("Kunne ikke hente innstillinger");
      return res.json();
    },
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: async () => {
      const res = await fetch("/api/categories");
      if (!res.ok) throw new Error("Kunne ikke hente kategorier");
      return res.json();
    },
  });

  const generateProposalsMutation = useMutation({
    mutationFn: async (count: number) => {
      const res = await fetch("/api/admin/pipeline/generate-proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count }),
      });
      if (!res.ok) throw new Error("Kunne ikke generere forslag");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const approveMutation = useMutation({
    mutationFn: async ({ id, scheduledDate, categoryId }: { id: string; scheduledDate?: string; categoryId?: string }) => {
      const res = await fetch(`/api/admin/pipeline/proposals/${id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduledDate, categoryId }),
      });
      if (!res.ok) throw new Error("Kunne ikke godkjenne");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const generateOutlineMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/pipeline/proposals/${id}/generate-outline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error("Kunne ikke generere struktur");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const generateArticleMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/pipeline/proposals/${id}/generate-article`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error("Kunne ikke generere artikkel");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const publishMutation = useMutation({
    mutationFn: async ({ id, asDraft }: { id: string; asDraft: boolean }) => {
      const res = await fetch(`/api/admin/pipeline/proposals/${id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ asDraft }),
      });
      if (!res.ok) throw new Error("Kunne ikke publisere");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/pipeline/proposals/${id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error("Kunne ikke avvise");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/pipeline/proposals/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Kunne ikke slette");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-proposals"] });
    },
  });

  const statusCounts = allProposals.reduce((acc, p) => {
    acc[p.status] = (acc[p.status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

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
          <h2 className="text-2xl font-bold text-stone-900">Innholdspipeline</h2>
          <p className="text-stone-500 mt-1">AI-drevet innholdsproduksjon med redaksjonell kontroll</p>
        </div>
        <div className="flex border border-stone-200 divide-x divide-stone-200">
          {([
            { key: "inbox" as const, label: "Innboks", icon: Lightbulb },
            { key: "calendar" as const, label: "Kalender", icon: Calendar },
            { key: "settings" as const, label: "Innstillinger", icon: Settings },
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

      <div className="border-t border-stone-200 py-5">
        <div className="flex items-center gap-0">
          {PIPELINE_STEPS.map((step, i) => {
            const config = STATUS_CONFIG[step];
            const count = statusCounts[step] || 0;
            const isActive = statusFilter === step;
            return (
              <div key={step} className="flex items-center flex-1">
                <button
                  onClick={() => setStatusFilter(isActive ? "all" : step)}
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
                  <ChevronRight size={14} className="text-stone-300 mx-0.5 shrink-0" />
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
        />
      )}

      {activeView === "calendar" && (
        <CalendarView
          proposals={proposals}
          calendarMonth={calendarMonth}
          setCalendarMonth={setCalendarMonth}
        />
      )}

      {activeView === "settings" && (
        <SettingsView settings={settings} />
      )}

      {detailProposal && (
        <ProposalDetailDialog
          proposal={detailProposal}
          onClose={() => setDetailProposal(null)}
          categories={categories}
          getNextAction={getNextAction}
          publishMutation={publishMutation}
        />
      )}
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
              <SelectItem value="all">Alle statuser</SelectItem>
              <SelectItem value="suggested">Foreslått</SelectItem>
              <SelectItem value="approved">Godkjent</SelectItem>
              <SelectItem value="structured">Strukturert</SelectItem>
              <SelectItem value="written">Skrevet</SelectItem>
              <SelectItem value="published">Publisert</SelectItem>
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
        <div className="text-center py-16 text-stone-400 border-t border-stone-200">Laster forslag...</div>
      ) : proposals.length === 0 ? (
        <div className="text-center py-16 border-t border-stone-200">
          <Lightbulb size={40} className="mx-auto text-stone-300 mb-3" />
          <h3 className="text-base font-medium text-stone-700 mb-1">Ingen forslag ennå</h3>
          <p className="text-sm text-stone-400">Klikk «Generer nye forslag» for å la AI foreslå artikkelideer</p>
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

                  <button
                    className="flex-1 text-left min-w-0"
                    onClick={() => setExpandedId(isExpanded ? null : proposal.id)}
                  >
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 ${config.bg} ${config.color}`}>
                        <config.icon size={11} />
                        {config.label}
                      </span>
                      <span className="text-xs text-stone-400">
                        {new Date(proposal.createdAt).toLocaleDateString("nb-NO")}
                      </span>
                      {proposal.scheduledDate && (
                        <span className="text-xs text-stone-400 flex items-center gap-1">
                          <Clock size={10} />
                          {new Date(proposal.scheduledDate).toLocaleDateString("nb-NO")}
                        </span>
                      )}
                    </div>
                    <h3 className="font-medium text-stone-900 truncate">{proposal.title}</h3>
                    <p className="text-sm text-stone-500 mt-0.5 truncate">{proposal.keyword}</p>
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
                      className="p-1.5 text-stone-400 hover:text-stone-700 transition-colors"
                      data-testid={`button-detail-${proposal.id}`}
                    >
                      <Eye size={15} />
                    </button>
                    {proposal.status !== "published" && (
                      <button
                        onClick={() => rejectMutation.mutate(proposal.id)}
                        className="p-1.5 text-stone-300 hover:text-red-500 transition-colors"
                        data-testid={`button-reject-${proposal.id}`}
                      >
                        <X size={15} />
                      </button>
                    )}
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : proposal.id)}
                      className="p-1.5 text-stone-400"
                    >
                      {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="pl-7 pr-4 pb-4 space-y-3">
                    <div className="border-t border-stone-200 pt-3">
                      <p className="text-xs font-medium text-stone-400 uppercase tracking-wide mb-1">Begrunnelse</p>
                      <p className="text-sm text-stone-700 leading-relaxed">{proposal.reasoning}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-stone-400 uppercase tracking-wide mb-1">Intro-forhåndsvisning</p>
                      <p className="text-sm text-stone-600 italic leading-relaxed">{proposal.introPreview}</p>
                    </div>

                    {proposal.outline && (
                      <OutlinePreview outline={proposal.outline} />
                    )}

                    {proposal.generatedContent && (
                      <ArticlePreview content={proposal.generatedContent} />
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
                        className="text-xs text-stone-400 hover:text-red-500 transition-colors ml-auto flex items-center gap-1"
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

function OutlinePreview({ outline }: { outline: string }) {
  let parsed;
  try { parsed = JSON.parse(outline); } catch { return null; }
  if (!parsed?.outline) return null;

  return (
    <div>
      <p className="text-xs font-medium text-stone-400 uppercase tracking-wide mb-2">Artikkelstruktur</p>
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
          <p className="text-xs text-stone-400 mt-1">Estimert lengde: ~{parsed.estimatedWordCount} ord</p>
        )}
      </div>
    </div>
  );
}

function ArticlePreview({ content }: { content: string }) {
  let parsed;
  try { parsed = JSON.parse(content); } catch { return null; }
  const [showFull, setShowFull] = useState(false);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-medium text-stone-400 uppercase tracking-wide">Generert artikkel</p>
        <button
          onClick={() => setShowFull(!showFull)}
          className="text-xs text-stone-500 hover:text-stone-700 transition-colors"
        >
          {showFull ? "Skjul" : "Vis innhold"}
        </button>
      </div>
      <div className="border border-stone-200 p-3">
        <p className="text-sm font-medium text-stone-800">{parsed.title}</p>
        <p className="text-xs text-stone-500 mt-1">{parsed.metaDescription}</p>
        {parsed.keywords && (
          <div className="flex flex-wrap gap-1 mt-2">
            {parsed.keywords.split(",").map((kw: string, i: number) => (
              <span key={i} className="text-xs bg-stone-100 text-stone-600 px-2 py-0.5">{kw.trim()}</span>
            ))}
          </div>
        )}
        {showFull && (
          <div
            className="mt-3 pt-3 border-t border-stone-200 prose prose-sm max-w-none text-stone-700"
            dangerouslySetInnerHTML={{ __html: parsed.content }}
          />
        )}
      </div>
    </div>
  );
}

function CalendarView({
  proposals,
  calendarMonth,
  setCalendarMonth,
}: {
  proposals: ContentProposal[];
  calendarMonth: Date;
  setCalendarMonth: (d: Date) => void;
}) {
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startPad = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1;
  const totalDays = lastDay.getDate();

  const scheduledProposals = proposals.filter(p => p.scheduledDate);
  const getProposalsForDay = (day: number) => {
    const date = new Date(year, month, day);
    return scheduledProposals.filter(p => {
      const sd = new Date(p.scheduledDate!);
      return sd.getFullYear() === date.getFullYear() && sd.getMonth() === date.getMonth() && sd.getDate() === date.getDate();
    });
  };

  const publishedByDate = proposals.filter(p => p.status === "published" && p.updatedAt).reduce((acc, p) => {
    const d = new Date(p.updatedAt).toDateString();
    acc[d] = (acc[d] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const monthNames = ["Januar", "Februar", "Mars", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Desember"];
  const dayNames = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];

  return (
    <div className="border-t border-stone-200 pt-5">
      <div className="flex items-center justify-between mb-5">
        <h3 className="text-lg font-bold text-stone-900">{monthNames[month]} {year}</h3>
        <div className="flex border border-stone-200 divide-x divide-stone-200">
          <button
            className="px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50 transition-colors"
            onClick={() => setCalendarMonth(new Date(year, month - 1, 1))}
          >
            &larr;
          </button>
          <button
            className="px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50 transition-colors"
            onClick={() => setCalendarMonth(new Date())}
          >
            I dag
          </button>
          <button
            className="px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50 transition-colors"
            onClick={() => setCalendarMonth(new Date(year, month + 1, 1))}
          >
            &rarr;
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 border border-stone-200">
        {dayNames.map(d => (
          <div key={d} className="text-center text-xs font-medium text-stone-400 uppercase tracking-wide py-2 border-b border-stone-200 bg-stone-50">{d}</div>
        ))}
        {Array.from({ length: startPad }).map((_, i) => (
          <div key={`pad-${i}`} className="h-24 bg-stone-50/50 border-b border-r border-stone-200" />
        ))}
        {Array.from({ length: totalDays }).map((_, i) => {
          const day = i + 1;
          const dayProposals = getProposalsForDay(day);
          const isToday = new Date().toDateString() === new Date(year, month, day).toDateString();

          return (
            <div
              key={day}
              className={`h-24 border-b border-r border-stone-200 p-1.5 overflow-hidden ${
                isToday ? "bg-amber-50/50" : "bg-white"
              }`}
            >
              <div className={`text-xs font-medium mb-1 ${isToday ? "text-stone-900 font-bold" : "text-stone-500"}`}>
                {day}
              </div>
              <div className="space-y-0.5">
                {dayProposals.slice(0, 2).map(p => {
                  const config = STATUS_CONFIG[p.status] || STATUS_CONFIG.suggested;
                  return (
                    <div
                      key={p.id}
                      className={`text-[10px] leading-tight px-1 py-0.5 truncate ${config.bg} ${config.color}`}
                      title={p.title}
                    >
                      {p.title}
                    </div>
                  );
                })}
                {dayProposals.length > 2 && (
                  <div className="text-[10px] text-stone-400">+{dayProposals.length - 2} til</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SettingsView({ settings }: { settings?: PipelineSettings }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    articlesPerWeek: 3,
    focusKeywords: "",
    focusTopics: "",
    defaultTone: "informativ",
    defaultAudience: "Norske kvinner 25-55 år interessert i hudpleie, solbrunhet og skjønnhet",
    defaultLength: "medium",
    autoGenerateProposals: true,
  });

  useEffect(() => {
    if (settings) {
      setForm({
        articlesPerWeek: settings.articlesPerWeek || 3,
        focusKeywords: settings.focusKeywords || "",
        focusTopics: settings.focusTopics || "",
        defaultTone: settings.defaultTone || "informativ",
        defaultAudience: settings.defaultAudience || "Norske kvinner 25-55 år interessert i hudpleie, solbrunhet og skjønnhet",
        defaultLength: settings.defaultLength || "medium",
        autoGenerateProposals: settings.autoGenerateProposals ?? true,
      });
    }
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: async (data: typeof form) => {
      const res = await fetch("/api/admin/pipeline/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error("Kunne ikke lagre innstillinger");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
    },
  });

  return (
    <div className="border-t border-stone-200 pt-5 max-w-2xl">
      <h3 className="text-lg font-bold text-stone-900 mb-6">Pipeline-innstillinger</h3>
      <div className="space-y-5">
        <div>
          <label className="text-sm font-medium text-stone-600 mb-1.5 block">Artikler per uke</label>
          <Input
            type="number"
            min={1}
            max={14}
            value={form.articlesPerWeek}
            onChange={e => setForm({ ...form, articlesPerWeek: parseInt(e.target.value) || 3 })}
            className="border-stone-200 rounded-none"
            data-testid="input-articles-per-week"
          />
        </div>
        <div className="border-t border-stone-100 pt-5">
          <label className="text-sm font-medium text-stone-600 mb-1.5 block">Fokussøkeord (kommaseparert)</label>
          <Textarea
            value={form.focusKeywords}
            onChange={e => setForm({ ...form, focusKeywords: e.target.value })}
            placeholder="betakaroten, solbrun, hudpleie, vitamin A"
            rows={2}
            className="border-stone-200 rounded-none"
            data-testid="input-focus-keywords"
          />
        </div>
        <div>
          <label className="text-sm font-medium text-stone-600 mb-1.5 block">Fokustemaer (kommaseparert)</label>
          <Textarea
            value={form.focusTopics}
            onChange={e => setForm({ ...form, focusTopics: e.target.value })}
            placeholder="solbrunhet, hudpleie, ernæring"
            rows={2}
            className="border-stone-200 rounded-none"
            data-testid="input-focus-topics"
          />
        </div>
        <div className="border-t border-stone-100 pt-5">
          <label className="text-sm font-medium text-stone-600 mb-1.5 block">Standard tone</label>
          <Select value={form.defaultTone} onValueChange={v => setForm({ ...form, defaultTone: v })}>
            <SelectTrigger className="border-stone-200 rounded-none" data-testid="select-default-tone">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="informativ">Informativ</SelectItem>
              <SelectItem value="profesjonell">Profesjonell</SelectItem>
              <SelectItem value="uformell">Uformell</SelectItem>
              <SelectItem value="vitenskapelig">Vitenskapelig</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium text-stone-600 mb-1.5 block">Målgruppe</label>
          <Input
            value={form.defaultAudience}
            onChange={e => setForm({ ...form, defaultAudience: e.target.value })}
            className="border-stone-200 rounded-none"
            data-testid="input-default-audience"
          />
        </div>
        <div>
          <label className="text-sm font-medium text-stone-600 mb-1.5 block">Standard lengde</label>
          <Select value={form.defaultLength} onValueChange={v => setForm({ ...form, defaultLength: v })}>
            <SelectTrigger className="border-stone-200 rounded-none" data-testid="select-default-length">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="short">Kort (800-1200 ord)</SelectItem>
              <SelectItem value="medium">Medium (1500-2000 ord)</SelectItem>
              <SelectItem value="long">Lang (2500-3500 ord)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="border-t border-stone-100 pt-5">
          <Button
            onClick={() => saveMutation.mutate(form)}
            disabled={saveMutation.isPending}
            className="bg-stone-900 hover:bg-stone-800 text-white rounded-none"
            data-testid="button-save-settings"
          >
            {saveMutation.isPending ? <RefreshCw size={16} className="mr-2 animate-spin" /> : <Save size={16} className="mr-2" />}
            Lagre innstillinger
          </Button>
          {saveMutation.isSuccess && (
            <p className="text-sm text-green-600 mt-2">Innstillinger lagret!</p>
          )}
        </div>
      </div>
    </div>
  );
}

function ProposalDetailDialog({
  proposal,
  onClose,
  categories,
  getNextAction,
  publishMutation,
}: {
  proposal: ContentProposal;
  onClose: () => void;
  categories: Category[];
  getNextAction: (p: ContentProposal) => any;
  publishMutation: any;
}) {
  const config = STATUS_CONFIG[proposal.status] || STATUS_CONFIG.suggested;
  const nextAction = getNextAction(proposal);
  const matchedCategory = categories.find(c => c.id === proposal.categoryId);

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
  const intentLabels: Record<string, { label: string; desc: string }> = {
    informational: { label: "Informasjonell", desc: "Brukeren søker kunnskap" },
    commercial: { label: "Kommersiell", desc: "Brukeren undersøker før kjøp" },
    transactional: { label: "Transaksjonell", desc: "Brukeren er klar til å handle" },
    navigational: { label: "Navigasjonell", desc: "Brukeren leter etter en spesifikk side" },
  };

  const currentStepIndex = PIPELINE_STEPS.indexOf(proposal.status);
  const headingCount = outline?.outline?.length || 0;
  const imageCount = proposal.plannedImageCount || outline?.plannedImageCount || null;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] p-0 gap-0 overflow-hidden rounded-none">
        <div className="bg-[#1C1C1C] text-white px-8 py-5">
          <DialogHeader className="p-0">
            <DialogTitle className="text-xl font-bold text-white leading-snug">{proposal.title}</DialogTitle>
          </DialogHeader>

          <div className="flex items-center gap-6 mt-4">
            {PIPELINE_STEPS.map((step, i) => {
              const stepConfig = STATUS_CONFIG[step];
              const isActive = step === proposal.status;
              const isDone = i < currentStepIndex;
              return (
                <div key={step} className="flex items-center gap-2">
                  <div className={`w-5 h-5 flex items-center justify-center text-[10px] font-bold ${
                    isActive ? "bg-white text-stone-900" : isDone ? "bg-white/30 text-white" : "bg-white/10 text-white/40"
                  }`}>
                    {isDone ? "✓" : i + 1}
                  </div>
                  <span className={`text-xs font-medium ${isActive ? "text-white" : isDone ? "text-white/60" : "text-white/30"}`}>
                    {stepConfig.label}
                  </span>
                  {i < PIPELINE_STEPS.length - 1 && <ChevronRight size={12} className="text-white/20 ml-1" />}
                </div>
              );
            })}
          </div>
        </div>

        <div className="overflow-y-auto bg-white" style={{ maxHeight: "calc(90vh - 200px)" }}>

          <div className="bg-stone-50 border-b border-stone-200 px-8 py-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4">
              <div className="flex items-start gap-2.5">
                <Tag size={14} className="text-stone-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Søkeord</p>
                  <p className="text-sm font-semibold text-stone-900 mt-0.5">{proposal.keyword}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <FileBarChart size={14} className="text-stone-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Lengde</p>
                  <p className="text-sm font-semibold text-stone-900 mt-0.5">
                    {lengthLabels[proposal.articleLength || "medium"] || "Medium"}
                    <span className="text-stone-400 font-normal ml-1">({lengthWords[proposal.articleLength || "medium"] || "1 500–2 000"} ord)</span>
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <ImageIcon size={14} className="text-stone-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Bilder</p>
                  <p className="text-sm font-semibold text-stone-900 mt-0.5">{imageCount ?? "Ikke satt"}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Target size={14} className="text-stone-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Søkeintensjon</p>
                  <p className="text-sm font-semibold text-stone-900 mt-0.5">
                    {proposal.searchIntent ? (intentLabels[proposal.searchIntent]?.label || proposal.searchIntent) : "Ikke satt"}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Users size={14} className="text-stone-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Målgruppe</p>
                  <p className="text-sm text-stone-700 mt-0.5">{proposal.targetAudience || "Standard"}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Palette size={14} className="text-stone-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Tone</p>
                  <p className="text-sm text-stone-700 mt-0.5 capitalize">{proposal.tone || "Informativ"}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Hash size={14} className="text-stone-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Kategori</p>
                  <p className="text-sm text-stone-700 mt-0.5">{matchedCategory?.name || "Ikke tildelt"}</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Calendar size={14} className="text-stone-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Planlagt dato</p>
                  <p className="text-sm text-stone-700 mt-0.5">
                    {proposal.scheduledDate ? new Date(proposal.scheduledDate).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" }) : "Ikke planlagt"}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="px-8 py-6">
            <div className="max-w-2xl mx-auto space-y-8">

              {proposal.contentGoal && (
                <div>
                  <h3 className="text-sm font-bold text-stone-900 mb-2 flex items-center gap-2">
                    <Target size={14} className="text-stone-500" />
                    Konverteringsmål
                  </h3>
                  <p className="text-[15px] text-stone-600 leading-7">{proposal.contentGoal}</p>
                  {proposal.searchIntent && intentLabels[proposal.searchIntent] && (
                    <p className="text-sm text-stone-400 mt-1">{intentLabels[proposal.searchIntent].desc}</p>
                  )}
                </div>
              )}

              <div className={proposal.contentGoal ? "border-t border-stone-200 pt-8" : ""}>
                <h3 className="text-sm font-bold text-stone-900 mb-3">Begrunnelse</h3>
                <p className="text-[15px] text-stone-600 leading-7">{proposal.reasoning}</p>
              </div>

              <div className="border-t border-stone-200 pt-8">
                <h3 className="text-sm font-bold text-stone-900 mb-3">Intro-forhåndsvisning</h3>
                <div className="bg-stone-50 border-l-4 border-stone-400 px-5 py-4">
                  <p className="text-[15px] text-stone-600 italic leading-7">{proposal.introPreview}</p>
                </div>
              </div>

              {outline && (
                <div className="border-t border-stone-200 pt-8">
                  <h3 className="text-sm font-bold text-stone-900 mb-2">Artikkelstruktur</h3>
                  <p className="text-xs text-stone-400 mb-5">{headingCount} seksjoner · {outline.estimatedWordCount || "—"} ord estimert{imageCount ? ` · ${imageCount} bilder planlagt` : ""}</p>

                  <div className="mb-5">
                    <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider mb-1">SEO-tittel</p>
                    <p className="text-lg font-semibold text-stone-900">{outline.metaTitle}</p>
                    {outline.metaTitle && (
                      <p className="text-xs text-stone-400 mt-0.5">{outline.metaTitle.length}/60 tegn</p>
                    )}
                  </div>

                  <div className="mb-6">
                    <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider mb-1">Meta-beskrivelse</p>
                    <p className="text-[15px] text-stone-600 leading-7">{outline.metaDescription}</p>
                    {outline.metaDescription && (
                      <p className="text-xs text-stone-400 mt-0.5">{outline.metaDescription.length}/160 tegn</p>
                    )}
                  </div>

                  <div className="border-t border-stone-200 pt-5">
                    <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider mb-4">Innholdsfortegnelse</p>
                    <div className="space-y-2.5">
                      {outline.outline?.map((item: any, i: number) => (
                        <div key={i} className={`flex items-start gap-3 ${item.type === "h3" ? "ml-6" : ""}`}>
                          <span className={`shrink-0 mt-0.5 text-[10px] font-bold font-mono w-7 h-5 flex items-center justify-center ${item.type === "h3" ? "bg-stone-100 text-stone-400" : "bg-stone-900 text-white"}`}>
                            {item.type?.toUpperCase() || "H2"}
                          </span>
                          <div>
                            <span className={`text-[15px] ${item.type === "h3" ? "text-stone-500" : "font-semibold text-stone-800"}`}>
                              {item.heading}
                            </span>
                            {item.description && <p className="text-sm text-stone-400 mt-0.5">{item.description}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {outline.faqItems && outline.faqItems.length > 0 && (
                    <div className="border-t border-stone-200 mt-6 pt-5">
                      <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider mb-4">FAQ ({outline.faqItems.length} spørsmål)</p>
                      <div className="space-y-4">
                        {outline.faqItems.map((faq: any, i: number) => (
                          <div key={i}>
                            <p className="text-[15px] font-semibold text-stone-800">{faq.question}</p>
                            <p className="text-[15px] text-stone-500 mt-1 leading-7">{faq.answer}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(internalLinks.length > 0 || externalLinks.length > 0) && (
                <div className="border-t border-stone-200 pt-8">
                  <h3 className="text-sm font-bold text-stone-900 mb-5">Lenkeplan</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    {internalLinks.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                          <Link2 size={12} />
                          Interne lenker ({internalLinks.length})
                        </p>
                        <div className="space-y-2">
                          {internalLinks.map((link: any, i: number) => {
                            const slug = typeof link === "string" ? link : link.slug;
                            const anchor = typeof link === "string" ? link : link.anchor;
                            return (
                              <div key={i} className="flex items-center gap-2 text-sm">
                                <Link2 size={12} className="text-blue-400 shrink-0" />
                                <span className="text-stone-700">{anchor || slug}</span>
                                <span className="text-stone-300 text-xs font-mono truncate">{slug}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {externalLinks.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                          <ExternalLink size={12} />
                          Eksterne lenker ({externalLinks.length})
                        </p>
                        <div className="space-y-2">
                          {externalLinks.map((link: any, i: number) => (
                            <div key={i} className="flex items-start gap-2 text-sm">
                              <ExternalLink size={12} className="text-green-400 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <span className="text-stone-700">{link.anchor}</span>
                                <p className="text-stone-300 text-xs truncate">{link.url}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {article && (
                <div className="border-t border-stone-200 pt-8">
                  <h3 className="text-sm font-bold text-stone-900 mb-5">Generert artikkel</h3>
                  <div className="bg-stone-50 border border-stone-200 px-8 py-6">
                    <h4 className="text-xl font-bold text-stone-900 mb-2">{article.title}</h4>
                    <p className="text-sm text-stone-500 mb-5 pb-5 border-b border-stone-200">{article.metaDescription}</p>
                    <div
                      className="prose prose-stone max-w-none prose-lg prose-headings:text-stone-900 prose-headings:font-bold prose-p:text-stone-700 prose-p:leading-8 prose-li:text-stone-700 prose-li:leading-8"
                      dangerouslySetInnerHTML={{ __html: article.content }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="border-t border-stone-200 bg-stone-50 px-8 py-4 flex items-center gap-3">
          {nextAction && (
            <Button
              onClick={nextAction.action}
              disabled={nextAction.loading}
              className="bg-stone-900 hover:bg-stone-800 text-white rounded-none h-9 px-4 text-sm"
            >
              {nextAction.loading ? <RefreshCw size={14} className="animate-spin mr-2" /> : <nextAction.icon size={14} className="mr-2" />}
              {nextAction.label}
            </Button>
          )}
          {proposal.status === "written" && (
            <Button
              variant="outline"
              className="rounded-none h-9 px-4 text-sm"
              onClick={() => publishMutation.mutate({ id: proposal.id, asDraft: true })}
            >
              <Edit size={14} className="mr-2" /> Lagre som utkast
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} className="ml-auto rounded-none h-9 px-4 text-sm">
            Lukk
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
