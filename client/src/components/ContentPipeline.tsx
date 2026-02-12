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

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; icon: any }> = {
  suggested: { label: "Foreslått", color: "text-blue-400", bg: "bg-blue-500/10 border-blue-500/30", icon: Lightbulb },
  approved: { label: "Godkjent", color: "text-amber-400", bg: "bg-amber-500/10 border-amber-500/30", icon: Check },
  structured: { label: "Strukturert", color: "text-purple-400", bg: "bg-purple-500/10 border-purple-500/30", icon: BookOpen },
  written: { label: "Skrevet", color: "text-green-400", bg: "bg-green-500/10 border-green-500/30", icon: FileText },
  published: { label: "Publisert", color: "text-emerald-400", bg: "bg-emerald-500/10 border-emerald-500/30", icon: Send },
  rejected: { label: "Avvist", color: "text-red-400", bg: "bg-red-500/10 border-red-500/30", icon: X },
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
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-stone-900">Innholdspipeline</h2>
          <p className="text-stone-500 mt-1">AI-drevet innholdsproduksjon med redaksjonell kontroll</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant={activeView === "inbox" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveView("inbox")}
            data-testid="button-pipeline-inbox"
          >
            <Lightbulb size={16} className="mr-1" /> Innboks
          </Button>
          <Button
            variant={activeView === "calendar" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveView("calendar")}
            data-testid="button-pipeline-calendar"
          >
            <Calendar size={16} className="mr-1" /> Kalender
          </Button>
          <Button
            variant={activeView === "settings" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveView("settings")}
            data-testid="button-pipeline-settings"
          >
            <Settings size={16} className="mr-1" /> Innstillinger
          </Button>
        </div>
      </div>

      {/* Pipeline progress bar */}
      <div className="bg-white rounded-xl border border-stone-200 p-4">
        <div className="flex items-center justify-between gap-2">
          {PIPELINE_STEPS.map((step, i) => {
            const config = STATUS_CONFIG[step];
            const count = statusCounts[step] || 0;
            return (
              <div key={step} className="flex items-center flex-1">
                <button
                  onClick={() => setStatusFilter(statusFilter === step ? "all" : step)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-all flex-1 ${
                    statusFilter === step ? config.bg + " border-current" : "border-stone-200 hover:border-stone-300"
                  }`}
                  data-testid={`button-filter-${step}`}
                >
                  <config.icon size={16} className={config.color} />
                  <div className="text-left">
                    <div className={`text-xs font-medium ${config.color}`}>{config.label}</div>
                    <div className="text-lg font-bold text-stone-900">{count}</div>
                  </div>
                </button>
                {i < PIPELINE_STEPS.length - 1 && (
                  <ArrowRight size={16} className="text-stone-300 mx-1 shrink-0" />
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
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-44" data-testid="select-status-filter">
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
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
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
        <div className="text-center py-12 text-stone-400">Laster forslag...</div>
      ) : proposals.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-xl border border-stone-200">
          <Lightbulb size={48} className="mx-auto text-stone-300 mb-4" />
          <h3 className="text-lg font-medium text-stone-900 mb-2">Ingen forslag ennå</h3>
          <p className="text-stone-500 mb-4">Klikk "Generer nye forslag" for å la AI foreslå artikkelideer</p>
        </div>
      ) : (
        <div className="space-y-2">
          {proposals.map(proposal => {
            const config = STATUS_CONFIG[proposal.status] || STATUS_CONFIG.suggested;
            const nextAction = getNextAction(proposal);
            const isExpanded = expandedId === proposal.id;

            return (
              <div
                key={proposal.id}
                className={`bg-white rounded-xl border transition-all ${
                  isExpanded ? "border-[#D4AF37]/50 shadow-sm" : "border-stone-200 hover:border-stone-300"
                }`}
                data-testid={`card-proposal-${proposal.id}`}
              >
                <div className="p-4 flex items-center gap-4">
                  <div className={`w-2 h-12 rounded-full shrink-0 ${config.color.replace("text-", "bg-")}`} />
                  
                  <button
                    className="flex-1 text-left"
                    onClick={() => setExpandedId(isExpanded ? null : proposal.id)}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${config.bg} ${config.color}`}>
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
                    <h3 className="font-medium text-stone-900">{proposal.title}</h3>
                    <p className="text-sm text-stone-500 mt-0.5">{proposal.keyword}</p>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {nextAction && (
                      <Button
                        size="sm"
                        onClick={nextAction.action}
                        disabled={nextAction.loading}
                        className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                        data-testid={`button-action-${proposal.id}`}
                      >
                        {nextAction.loading ? (
                          <RefreshCw size={14} className="animate-spin mr-1" />
                        ) : (
                          <nextAction.icon size={14} className="mr-1" />
                        )}
                        {nextAction.label}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDetailProposal(proposal)}
                      data-testid={`button-detail-${proposal.id}`}
                    >
                      <Eye size={14} />
                    </Button>
                    {proposal.status !== "published" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => rejectMutation.mutate(proposal.id)}
                        className="text-red-400 hover:text-red-600"
                        data-testid={`button-reject-${proposal.id}`}
                      >
                        <X size={14} />
                      </Button>
                    )}
                    {isExpanded ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-4 pb-4 border-t border-stone-100 pt-3 space-y-3">
                    <div>
                      <p className="text-xs font-medium text-stone-500 mb-1">Begrunnelse</p>
                      <p className="text-sm text-stone-700">{proposal.reasoning}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-stone-500 mb-1">Intro-forhåndsvisning</p>
                      <p className="text-sm text-stone-600 italic">{proposal.introPreview}</p>
                    </div>

                    {proposal.outline && (
                      <OutlinePreview outline={proposal.outline} />
                    )}

                    {proposal.generatedContent && (
                      <ArticlePreview content={proposal.generatedContent} />
                    )}

                    <div className="flex items-center gap-2 pt-2">
                      {proposal.status === "written" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => publishMutation.mutate({ id: proposal.id, asDraft: true })}
                          data-testid={`button-draft-${proposal.id}`}
                        >
                          <Edit size={14} className="mr-1" /> Lagre som utkast
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => deleteMutation.mutate(proposal.id)}
                        className="text-red-400 hover:text-red-600 ml-auto"
                        data-testid={`button-delete-${proposal.id}`}
                      >
                        <Trash2 size={14} className="mr-1" /> Slett
                      </Button>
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
      <p className="text-xs font-medium text-stone-500 mb-1">Artikkelstruktur</p>
      <div className="bg-stone-50 rounded-lg p-3 space-y-1">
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
      <div className="flex items-center justify-between mb-1">
        <p className="text-xs font-medium text-stone-500">Generert artikkel</p>
        <Button variant="ghost" size="sm" onClick={() => setShowFull(!showFull)}>
          {showFull ? "Skjul" : "Vis innhold"}
        </Button>
      </div>
      <div className="bg-stone-50 rounded-lg p-3">
        <p className="text-sm font-medium text-stone-800">{parsed.title}</p>
        <p className="text-xs text-stone-500 mt-1">{parsed.metaDescription}</p>
        {parsed.keywords && (
          <div className="flex flex-wrap gap-1 mt-2">
            {parsed.keywords.split(",").map((kw: string, i: number) => (
              <span key={i} className="text-xs bg-stone-200 px-2 py-0.5 rounded">{kw.trim()}</span>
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
    <div className="bg-white rounded-xl border border-stone-200 p-6">
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-lg font-bold text-stone-900">{monthNames[month]} {year}</h3>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setCalendarMonth(new Date(year, month - 1, 1))}>
            &larr;
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCalendarMonth(new Date())}>
            I dag
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCalendarMonth(new Date(year, month + 1, 1))}>
            &rarr;
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {dayNames.map(d => (
          <div key={d} className="text-center text-xs font-medium text-stone-500 py-2">{d}</div>
        ))}
        {Array.from({ length: startPad }).map((_, i) => (
          <div key={`pad-${i}`} className="h-24 rounded-lg bg-stone-50" />
        ))}
        {Array.from({ length: totalDays }).map((_, i) => {
          const day = i + 1;
          const dayProposals = getProposalsForDay(day);
          const isToday = new Date().toDateString() === new Date(year, month, day).toDateString();

          return (
            <div
              key={day}
              className={`h-24 rounded-lg border p-1.5 overflow-hidden ${
                isToday ? "border-[#D4AF37] bg-[#D4AF37]/5" : "border-stone-100 bg-white"
              }`}
            >
              <div className={`text-xs font-medium mb-1 ${isToday ? "text-[#D4AF37]" : "text-stone-600"}`}>
                {day}
              </div>
              <div className="space-y-0.5">
                {dayProposals.slice(0, 2).map(p => {
                  const config = STATUS_CONFIG[p.status] || STATUS_CONFIG.suggested;
                  return (
                    <div
                      key={p.id}
                      className={`text-[10px] px-1 py-0.5 rounded truncate ${config.bg} ${config.color}`}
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
    <div className="bg-white rounded-xl border border-stone-200 p-6 max-w-2xl">
      <h3 className="text-lg font-bold text-stone-900 mb-6">Pipeline-innstillinger</h3>
      <div className="space-y-5">
        <div>
          <label className="text-sm font-medium text-stone-700 mb-1 block">Artikler per uke</label>
          <Input
            type="number"
            min={1}
            max={14}
            value={form.articlesPerWeek}
            onChange={e => setForm({ ...form, articlesPerWeek: parseInt(e.target.value) || 3 })}
            data-testid="input-articles-per-week"
          />
        </div>
        <div>
          <label className="text-sm font-medium text-stone-700 mb-1 block">Fokussøkeord (kommaseparert)</label>
          <Textarea
            value={form.focusKeywords}
            onChange={e => setForm({ ...form, focusKeywords: e.target.value })}
            placeholder="betakaroten, solbrun, hudpleie, vitamin A"
            rows={2}
            data-testid="input-focus-keywords"
          />
        </div>
        <div>
          <label className="text-sm font-medium text-stone-700 mb-1 block">Fokustemaer (kommaseparert)</label>
          <Textarea
            value={form.focusTopics}
            onChange={e => setForm({ ...form, focusTopics: e.target.value })}
            placeholder="solbrunhet, hudpleie, ernæring"
            rows={2}
            data-testid="input-focus-topics"
          />
        </div>
        <div>
          <label className="text-sm font-medium text-stone-700 mb-1 block">Standard tone</label>
          <Select value={form.defaultTone} onValueChange={v => setForm({ ...form, defaultTone: v })}>
            <SelectTrigger data-testid="select-default-tone">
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
          <label className="text-sm font-medium text-stone-700 mb-1 block">Målgruppe</label>
          <Input
            value={form.defaultAudience}
            onChange={e => setForm({ ...form, defaultAudience: e.target.value })}
            data-testid="input-default-audience"
          />
        </div>
        <div>
          <label className="text-sm font-medium text-stone-700 mb-1 block">Standard lengde</label>
          <Select value={form.defaultLength} onValueChange={v => setForm({ ...form, defaultLength: v })}>
            <SelectTrigger data-testid="select-default-length">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="short">Kort (800-1200 ord)</SelectItem>
              <SelectItem value="medium">Medium (1500-2000 ord)</SelectItem>
              <SelectItem value="long">Lang (2500-3500 ord)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button
          onClick={() => saveMutation.mutate(form)}
          disabled={saveMutation.isPending}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
          data-testid="button-save-settings"
        >
          {saveMutation.isPending ? <RefreshCw size={16} className="mr-2 animate-spin" /> : <Save size={16} className="mr-2" />}
          Lagre innstillinger
        </Button>
        {saveMutation.isSuccess && (
          <p className="text-sm text-green-600">Innstillinger lagret!</p>
        )}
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

  let outline: any = null;
  let article: any = null;
  try { if (proposal.outline) outline = JSON.parse(proposal.outline); } catch {}
  try { if (proposal.generatedContent) article = JSON.parse(proposal.generatedContent); } catch {}

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-2">
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${config.bg} ${config.color}`}>
              {config.label}
            </span>
          </div>
          <DialogTitle className="text-xl">{proposal.title}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 mt-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-medium text-stone-500">Søkeord</p>
              <p className="text-sm text-stone-800">{proposal.keyword}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-stone-500">Opprettet</p>
              <p className="text-sm text-stone-800">{new Date(proposal.createdAt).toLocaleString("nb-NO")}</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-stone-500 mb-1">Begrunnelse</p>
            <p className="text-sm text-stone-700 bg-stone-50 rounded-lg p-3">{proposal.reasoning}</p>
          </div>

          <div>
            <p className="text-xs font-medium text-stone-500 mb-1">Intro-forhåndsvisning</p>
            <p className="text-sm text-stone-600 italic bg-stone-50 rounded-lg p-3">{proposal.introPreview}</p>
          </div>

          {outline && (
            <div>
              <p className="text-xs font-medium text-stone-500 mb-2">Artikkelstruktur</p>
              <div className="bg-stone-50 rounded-lg p-4 space-y-2">
                <p className="text-sm font-medium text-stone-800">SEO-tittel: {outline.metaTitle}</p>
                <p className="text-xs text-stone-600">{outline.metaDescription}</p>
                <div className="mt-3 space-y-1">
                  {outline.outline?.map((item: any, i: number) => (
                    <div key={i} className={`text-sm ${item.type === "h3" ? "pl-4 text-stone-500" : "font-medium text-stone-700"}`}>
                      {item.heading}
                      {item.description && <span className="text-stone-400 text-xs ml-2">{item.description}</span>}
                    </div>
                  ))}
                </div>
                {outline.faqItems && (
                  <div className="mt-3 pt-2 border-t border-stone-200">
                    <p className="text-xs font-medium text-stone-500 mb-1">FAQ</p>
                    {outline.faqItems.map((faq: any, i: number) => (
                      <div key={i} className="mb-2">
                        <p className="text-sm font-medium text-stone-700">{faq.question}</p>
                        <p className="text-xs text-stone-500">{faq.answer}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {article && (
            <div>
              <p className="text-xs font-medium text-stone-500 mb-2">Generert artikkel</p>
              <div className="bg-stone-50 rounded-lg p-4">
                <h4 className="font-bold text-stone-900 mb-2">{article.title}</h4>
                <p className="text-xs text-stone-500 mb-3">{article.metaDescription}</p>
                <div
                  className="prose prose-sm max-w-none text-stone-700"
                  dangerouslySetInnerHTML={{ __html: article.content }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-4 border-t border-stone-200">
            {nextAction && (
              <Button
                onClick={nextAction.action}
                disabled={nextAction.loading}
                className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              >
                {nextAction.loading ? <RefreshCw size={14} className="animate-spin mr-1" /> : <nextAction.icon size={14} className="mr-1" />}
                {nextAction.label}
              </Button>
            )}
            {proposal.status === "written" && (
              <Button
                variant="outline"
                onClick={() => publishMutation.mutate({ id: proposal.id, asDraft: true })}
              >
                <Edit size={14} className="mr-1" /> Lagre som utkast
              </Button>
            )}
            <Button variant="ghost" onClick={onClose} className="ml-auto">
              Lukk
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
