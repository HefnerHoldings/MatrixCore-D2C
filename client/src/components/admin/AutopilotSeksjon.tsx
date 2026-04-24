import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ContentPlanTab } from "@/components/admin/ContentPlanTab";
import { ContentSettingsTab } from "@/components/admin/ContentSettingsTab";
import { AiMemoryTab } from "@/components/admin/AiMemoryTab";
import { PipelineKanbanBoard, PipelineQueueView, PipelineCalendarView } from "@/components/admin/PipelineKanbanBoard";
import { PipelineResultsTab } from "@/components/admin/PipelineResultsTab";
import { AutomationWizard, type AutomationWizardInitial, type WizardMode } from "@/components/admin/AutomationWizard";
import {
  Zap,
  Search,
  Settings,
  BarChart3,
  CheckCircle2,
  Clock,
  Loader2,
  AlertTriangle,
  FileText,
  ArrowRight,
  Columns3,
  Calendar,
  Beaker,
  Brain,
  List,
  Sparkles,
  FlaskConical,
  XCircle,
  RefreshCw,
} from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";

type AutopilotSection = "oversikt" | "sokeord" | "innstillinger" | "resultater";

const sectionMap: Record<string, AutopilotSection> = {
  oversikt: "oversikt",
  pipeline: "oversikt",
  ko: "oversikt",
  queue: "oversikt",
  sokeord: "sokeord",
  plans: "sokeord",
  planer: "sokeord",
  innstillinger: "innstillinger",
  strategy: "innstillinger",
  "ai-minne": "innstillinger",
  "ai-memory": "innstillinger",
  resultater: "resultater",
  results: "resultater",
};

const SUB_NAV_ITEMS = [
  { key: "oversikt", label: "Oversikt", icon: <Zap size={14} /> },
  { key: "sokeord", label: "Søkeord & Planer", icon: <Search size={14} /> },
  { key: "innstillinger", label: "Innstillinger & AI-minne", icon: <Settings size={14} /> },
  { key: "resultater", label: "Resultater", icon: <BarChart3 size={14} /> },
];

interface AutopilotSeksjonProps {
  initialSection?: string;
  onEditArticle?: (article: Record<string, unknown>) => void;
  onNewArticle?: () => void;
  onReviewArticle?: (articleId: string) => void;
}

interface PipelineStats {
  planned: number;
  approved: number;
  generating: number;
  generated: number;
  published: number;
  failed: number;
  total: number;
}

interface UnifiedItem {
  id: string;
  source: "proposal" | "planItem";
  title: string;
  keyword: string;
  column: string;
  status: string;
}

interface UnifiedStatus {
  columns: { planned: number; ready: number; inProgress: number; review: number; published: number };
  items: UnifiedItem[];
  weekSummary: { planned: number; inProgress: number; review: number; published: number; totalVolume: number };
}

interface ContentExperiment {
  id: string;
  name: string;
  type: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface ActiveExperiment {
  id: string;
  name: string;
  type: string;
  startDate: string;
  endDate: string;
  status: string;
}

function ActiveExperimentBanner({ experiment }: { experiment: ActiveExperiment }) {
  const startDate = new Date(experiment.startDate);
  const endDate = new Date(experiment.endDate);
  const now = new Date();
  const totalDays = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
  const elapsedDays = Math.min(totalDays, Math.ceil((now.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)));

  return (
    <div className="mb-4 bg-amber-50 border border-amber-200 px-4 py-2.5 flex items-center gap-3" data-testid="banner-active-experiment">
      <FlaskConical size={16} className="text-amber-600 flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <span className="text-sm font-medium text-amber-800">
          Eksperiment aktiv: {experiment.name}
        </span>
        <span className="text-xs text-amber-600 ml-2">
          — {elapsedDays} av {totalDays} dager
        </span>
      </div>
      <div className="w-20 bg-amber-100 h-1.5 flex-shrink-0">
        <div
          className="bg-amber-500 h-1.5 transition-all"
          style={{ width: `${Math.min(100, Math.round((elapsedDays / totalDays) * 100))}%` }}
        />
      </div>
    </div>
  );
}


function PipelineOverviewHeader({ stats }: { stats: PipelineStats }) {
  const steps = [
    { label: "Planlagt", count: stats.planned, icon: Clock, color: "text-stone-500", bg: "bg-stone-100", border: "border-stone-200" },
    { label: "Godkjent", count: stats.approved, icon: CheckCircle2, color: "text-stone-500", bg: "bg-stone-50", border: "border-stone-200" },
    { label: "Genereres", count: stats.generating, icon: Loader2, color: "text-stone-600", bg: "bg-stone-50", border: "border-stone-200" },
    { label: "Generert", count: stats.generated, icon: FileText, color: "text-[#D4AF37]", bg: "bg-stone-50", border: "border-stone-200" },
    { label: "Publisert", count: stats.published, icon: CheckCircle2, color: "text-stone-700", bg: "bg-stone-50", border: "border-stone-200" },
  ];

  return (
    <div className="mb-6" data-testid="pipeline-overview-header">
      <div className="flex items-center gap-3 mb-4">
        <h2 className="text-lg font-semibold text-stone-900">Autopilot Pipeline</h2>
        {stats.failed > 0 && (
          <span className="flex items-center gap-1 text-xs text-stone-500 bg-stone-50 border border-stone-200 px-2 py-0.5">
            <AlertTriangle size={12} /> {stats.failed} feilet
          </span>
        )}
      </div>
      <div className="flex items-center gap-1" data-testid="pipeline-steps">
        {steps.map((step, i) => (
          <div key={step.label} className="flex items-center">
            <div className={`flex items-center gap-2 px-3 py-2 ${step.bg} border ${step.border} ${step.count > 0 ? 'opacity-100' : 'opacity-50'}`}>
              <step.icon size={14} className={`${step.color} ${step.label === 'Genereres' && step.count > 0 ? 'animate-spin' : ''}`} />
              <div>
                <div className={`text-xs font-medium ${step.color}`}>{step.label}</div>
                <div className="text-sm font-bold text-stone-900">{step.count}</div>
              </div>
            </div>
            {i < steps.length - 1 && (
              <ArrowRight size={14} className="text-stone-300 mx-0.5 flex-shrink-0" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function WeekSummary({ summary, onStartAutomation }: {
  summary: UnifiedStatus["weekSummary"];
  onStartAutomation: () => void;
}) {
  return (
    <div id="siste-kjoring" className="bg-stone-50 border border-stone-200 px-4 py-3 mb-4 flex items-center justify-between flex-wrap gap-3 scroll-mt-24" data-testid="week-summary">
      <div className="flex items-center gap-4 text-sm">
        <span className="font-medium text-stone-700">Denne uken:</span>
        <span className="text-stone-600">{summary.planned} planlagt</span>
        <span className="text-stone-400">·</span>
        <span className="text-stone-600">{summary.inProgress} genereres</span>
        <span className="text-stone-400">·</span>
        <span className="text-stone-600">{summary.review} til godkjenning</span>
        <span className="text-stone-400">·</span>
        <span className="text-stone-600">{summary.published} publisert</span>
        {summary.totalVolume > 0 && (
          <>
            <span className="text-stone-400">·</span>
            <span className="text-stone-500 text-xs">Est. søkevolum: {summary.totalVolume.toLocaleString("nb-NO")}/mnd</span>
          </>
        )}
      </div>
      <Button
        size="sm"
        className="h-7 text-xs bg-stone-900 hover:bg-stone-800 text-white rounded-none"
        onClick={onStartAutomation}
        data-testid="button-start-automation"
      >
        <Sparkles size={12} className="mr-1.5" />
        Start automatisering
      </Button>
    </div>
  );
}

function ExperimentBanner({ experiments }: { experiments: ContentExperiment[] }) {
  const active = experiments.filter(e => e.status === "active");
  if (active.length === 0) return null;

  return (
    <div className="space-y-2 mb-4" data-testid="experiment-banner">
      {active.map(exp => {
        const now = new Date();
        const start = new Date(exp.startDate);
        const end = new Date(exp.endDate);
        const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        const elapsedDays = Math.min(totalDays, Math.ceil((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

        return (
          <div key={exp.id} className="bg-blue-50 border border-blue-200 px-4 py-2.5 flex items-center gap-3" data-testid={`experiment-banner-${exp.id}`}>
            <Beaker size={14} className="text-blue-600 shrink-0" />
            <span className="text-sm text-blue-800">
              <span className="font-medium">Eksperiment aktiv:</span> {exp.name} — {elapsedDays} av {totalDays} dager
            </span>
          </div>
        );
      })}
    </div>
  );
}

interface LatestScheduleRun {
  id: string;
  scheduleId: string | null;
  status: string;
  articleId: string | null;
  keyword: string | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt?: string | null;
  mode?: string | null;
  costEstimatedNok?: number | null;
  costActualNok?: number | null;
  qualityAvg?: number | null;
  imageQualityAvg?: number | null;
  manualEditsCount?: number | null;
  suggestionsGenerated?: Array<unknown> | null;
  suggestionsAccepted?: Array<unknown> | null;
}

const RUN_MODE_LABELS: Record<string, string> = {
  scheduled: "Planlagt",
  manual: "Kjør nå",
  single: "Enkel",
  weekly: "Ukesgenerering",
};

function LatestRunCard() {
  const { data: latest, isLoading } = useQuery<LatestScheduleRun | null>({
    queryKey: ["schedule-runs", "latest"],
    queryFn: () => apiRequest<LatestScheduleRun | null>("/api/admin/schedule-runs/latest"),
    refetchInterval: 30000,
  });

  if (isLoading || !latest) return null;

  const cost = latest.costActualNok ?? latest.costEstimatedNok ?? null;
  const isEstimate = latest.costActualNok == null && latest.costEstimatedNok != null;
  const editsCount = latest.manualEditsCount ?? 0;
  const suggGen = latest.suggestionsGenerated?.length ?? 0;
  const suggAcc = latest.suggestionsAccepted?.length ?? 0;
  const startedAt = new Date(latest.startedAt);
  const completedAt = latest.completedAt ? new Date(latest.completedAt) : null;
  const formatTime = (d: Date) => d.toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="bg-white border border-stone-200 px-4 py-3 mb-4" data-testid="latest-run-card">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
        <div className="flex items-center gap-2">
          {latest.status === "completed" && <CheckCircle2 size={14} className="text-[#D4AF37]" />}
          {latest.status === "failed" && <XCircle size={14} className="text-stone-500" />}
          {latest.status === "running" && <RefreshCw size={14} className="text-stone-400 animate-spin" />}
          <span className="text-sm font-medium text-stone-800">Siste kjøring</span>
          {latest.mode && (
            <span className="text-[10px] text-stone-600 bg-stone-100 px-1.5 py-0.5" data-testid="latest-run-mode">
              {RUN_MODE_LABELS[latest.mode] ?? latest.mode}
            </span>
          )}
          {latest.status === "running" && (
            <span className="text-[10px] text-stone-500">Kjører nå…</span>
          )}
        </div>
        <span className="text-[11px] text-stone-500" data-testid="latest-run-started">
          {formatTime(startedAt)}{completedAt ? ` → ${formatTime(completedAt)}` : ""}
        </span>
      </div>

      {latest.keyword && (
        <p className="text-sm text-stone-700 mb-2 truncate" data-testid="latest-run-keyword">
          {latest.keyword}
        </p>
      )}

      <div className="flex items-center gap-4 flex-wrap text-xs text-stone-600">
        {latest.qualityAvg != null && (
          <span data-testid="latest-run-quality">
            Kvalitet <strong className="text-stone-800">{latest.qualityAvg}</strong>
          </span>
        )}
        {latest.imageQualityAvg != null && (
          <span data-testid="latest-run-image-quality">
            Bilde <strong className="text-stone-800">{latest.imageQualityAvg}</strong>
          </span>
        )}
        {cost != null && (
          <span data-testid="latest-run-cost">
            Kost <strong className="text-stone-800">{cost} kr{isEstimate ? " (est.)" : ""}</strong>
          </span>
        )}
        {editsCount > 0 && (
          <span data-testid="latest-run-edits">
            Redigeringer <strong className="text-stone-800">{editsCount}</strong>
          </span>
        )}
        {suggGen > 0 && (
          <span data-testid="latest-run-suggestions">
            Forslag <strong className="text-stone-800">{suggAcc}/{suggGen}</strong> akseptert
          </span>
        )}
        {latest.status === "failed" && latest.errorMessage && (
          <span className="text-stone-700" data-testid="latest-run-error">
            <AlertTriangle size={11} className="inline mr-1 text-stone-500" />
            {latest.errorMessage.slice(0, 120)}
          </span>
        )}
      </div>
    </div>
  );
}

type OversiktView = "kanban" | "calendar" | "queue";

function OversiktTab() {
  const [viewMode, setViewMode] = useState<OversiktView>("kanban");

  const { data: unifiedData } = useQuery<UnifiedStatus>({
    queryKey: ["unified-pipeline-status"],
    queryFn: () => apiRequest<UnifiedStatus>("/api/admin/pipeline/unified-status"),
    refetchInterval: 15000,
  });

  const { data: experiments = [] } = useQuery<ContentExperiment[]>({
    queryKey: ["content-experiments"],
    queryFn: () => apiRequest<ContentExperiment[]>("/api/admin/content-experiments"),
  });

  // Wizard state. Detect ?wizard=open&runDraftId=...&step=... from URL (e.g. roundtrip from BlueprintEditor)
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardInitial, setWizardInitial] = useState<AutomationWizardInitial>({ mode: "weekly" });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("wizard") === "open") {
      const runDraftId = params.get("runDraftId") || undefined;
      const stepStr = params.get("step");
      const modeStr = params.get("mode") as WizardMode | null;
      setWizardInitial({
        mode: modeStr || "weekly",
        runDraftId,
        step: stepStr ? parseInt(stepStr) : undefined,
      });
      setWizardOpen(true);
      // Strip params from URL
      const url = new URL(window.location.href);
      url.searchParams.delete("wizard");
      url.searchParams.delete("runDraftId");
      url.searchParams.delete("step");
      url.searchParams.delete("mode");
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  const openWizard = (mode: WizardMode = "weekly") => {
    setWizardInitial({ mode });
    setWizardOpen(true);
  };

  const weekSummary = unifiedData?.weekSummary || { planned: 0, inProgress: 0, review: 0, published: 0, totalVolume: 0 };

  return (
    <div data-testid="oversikt-tab">
      <ExperimentBanner experiments={experiments} />
      <LatestRunCard />
      <WeekSummary
        summary={weekSummary}
        onStartAutomation={() => openWizard("weekly")}
      />
      <AutomationWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        initial={wizardInitial}
      />

      <div className="flex items-center justify-between mb-4">
        <div className="flex border border-stone-200 divide-x divide-stone-200">
          <button
            onClick={() => setViewMode("kanban")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "kanban" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
            }`}
            data-testid="button-view-kanban"
          >
            <Columns3 size={13} />
            Kolonner
          </button>
          <button
            onClick={() => setViewMode("queue")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "queue" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
            }`}
            data-testid="button-view-queue"
          >
            <List size={13} />
            Kø & Status
          </button>
          <button
            onClick={() => setViewMode("calendar")}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "calendar" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
            }`}
            data-testid="button-view-calendar"
          >
            <Calendar size={13} />
            Kalender
          </button>
        </div>
      </div>

      {viewMode === "kanban" ? (
        <PipelineKanbanBoard />
      ) : viewMode === "queue" ? (
        <PipelineQueueView />
      ) : (
        <PipelineCalendarView />
      )}
    </div>
  );
}

interface PipelineSettingsData {
  defaultTone?: string;
  defaultLength?: string;
  defaultAudience?: string;
  articlesPerWeek?: number;
  brandMentionLevel?: string;
  imagePreference?: string;
  styleGuide?: string;
  autoPublish?: boolean;
}

interface AiFeedbackRule {
  id: string;
  type: string;
  content: string;
  isActive: boolean;
}

function ActiveInstructionPreview() {
  const { data: settings } = useQuery<PipelineSettingsData>({
    queryKey: ["pipeline-settings"],
    queryFn: () => apiRequest<PipelineSettingsData>("/api/admin/pipeline-settings"),
  });

  const { data: rules = [] } = useQuery<AiFeedbackRule[]>({
    queryKey: ["ai-feedback-rules"],
    queryFn: () => apiRequest<AiFeedbackRule[]>("/api/admin/ai-feedback-rules"),
  });

  const activeRules = rules.filter(r => r.isActive);

  return (
    <div className="border border-stone-200 bg-stone-50 p-4 h-fit sticky top-4" data-testid="active-instruction-preview">
      <div className="flex items-center gap-2 mb-3">
        <FileText size={14} className="text-stone-600" />
        <span className="text-sm font-semibold text-stone-800">Aktive instruksjoner</span>
      </div>
      <div className="space-y-3 text-xs">
        {settings && (
          <>
            <div>
              <span className="font-medium text-stone-600">Tone:</span>{" "}
              <span className="text-stone-800">{settings.defaultTone || "Informativ"}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">Lengde:</span>{" "}
              <span className="text-stone-800">{settings.defaultLength || "Medium"}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">Målgruppe:</span>{" "}
              <span className="text-stone-800 line-clamp-2">{settings.defaultAudience || "Ikke definert"}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">Artikler/uke:</span>{" "}
              <span className="text-stone-800">{settings.articlesPerWeek ?? 3}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">Merkeomtale:</span>{" "}
              <span className="text-stone-800">{settings.brandMentionLevel || "Subtil"}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">Bilder:</span>{" "}
              <span className="text-stone-800">{settings.imagePreference || "Stock"}</span>
            </div>
            <div>
              <span className="font-medium text-stone-600">Auto-publiser:</span>{" "}
              <span className="text-stone-800">{settings.autoPublish ? "Ja" : "Nei"}</span>
            </div>
          </>
        )}
        {activeRules.length > 0 && (
          <div className="pt-2 border-t border-stone-200">
            <span className="font-medium text-stone-600 block mb-1.5">AI-regler ({activeRules.length}):</span>
            <ul className="space-y-1">
              {activeRules.slice(0, 5).map(rule => (
                <li key={rule.id} className="text-stone-700 flex items-start gap-1">
                  <span className="text-stone-400 mt-0.5">•</span>
                  <span className="line-clamp-2">{rule.content}</span>
                </li>
              ))}
              {activeRules.length > 5 && (
                <li className="text-stone-400">+{activeRules.length - 5} flere regler</li>
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function SettingsAndMemoryTab() {
  const [activePanel, setActivePanel] = useState<"settings" | "memory">("settings");

  return (
    <div data-testid="settings-memory-tab">
      <div className="flex border border-stone-200 divide-x divide-stone-200 mb-6">
        <button
          onClick={() => setActivePanel("settings")}
          className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium transition-colors ${
            activePanel === "settings" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
          }`}
          data-testid="button-panel-settings"
        >
          <Settings size={14} />
          Innstillinger
        </button>
        <button
          onClick={() => setActivePanel("memory")}
          className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium transition-colors ${
            activePanel === "memory" ? "bg-stone-900 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
          }`}
          data-testid="button-panel-memory"
        >
          <Brain size={14} />
          AI-minne & Regler
        </button>
      </div>

      <div className="grid grid-cols-[1fr_280px] gap-6">
        <div>
          {activePanel === "settings" ? (
            <ContentSettingsTab />
          ) : (
            <AiMemoryTab />
          )}
        </div>
        <ActiveInstructionPreview />
      </div>
    </div>
  );
}

export function AutopilotSeksjon({
  initialSection,
  onEditArticle,
  onNewArticle,
  onReviewArticle,
}: AutopilotSeksjonProps) {
  const resolveSection = (s?: string): AutopilotSection => {
    if (!s) return "oversikt";
    return sectionMap[s] ?? "oversikt";
  };

  const [activeSection, setActiveSection] = useState<AutopilotSection>(resolveSection(initialSection));

  useEffect(() => {
    setActiveSection(resolveSection(initialSection));
  }, [initialSection]);

  const { data: statsData } = useQuery<PipelineStats>({
    queryKey: ["autopilot-stats"],
    queryFn: async () => {
      const items = await apiRequest<Array<{ status: string }>>("/api/admin/content-plan-items");
      const stats: PipelineStats = { planned: 0, approved: 0, generating: 0, generated: 0, published: 0, failed: 0, total: 0 };
      for (const item of items) {
        const s = item.status as keyof PipelineStats;
        if (s in stats) stats[s]++;
        stats.total++;
      }
      return stats;
    },
    refetchInterval: 30000,
  });

  const { data: activeExperiment } = useQuery<ActiveExperiment | null>({
    queryKey: ["active-experiment"],
    queryFn: () => apiRequest<ActiveExperiment | null>("/api/admin/content-experiments/active"),
    refetchInterval: 60000,
  });

  const stats = statsData ?? { planned: 0, approved: 0, generating: 0, generated: 0, published: 0, failed: 0, total: 0 };

  return (
    <div data-testid="panel-autopilot-seksjon">
      <SubNav
        items={SUB_NAV_ITEMS}
        activeKey={activeSection}
        onSelect={(key) => setActiveSection(key as AutopilotSection)}
      />

      {activeExperiment && activeSection === "oversikt" && (
        <ActiveExperimentBanner experiment={activeExperiment} />
      )}

      <PipelineOverviewHeader stats={stats} />

      {activeSection === "oversikt" && (
        <OversiktTab />
      )}

      {activeSection === "sokeord" && (
        <ContentPlanTab />
      )}

      {activeSection === "resultater" && (
        <PipelineResultsTab />
      )}

      {activeSection === "innstillinger" && (
        <SettingsAndMemoryTab />
      )}
    </div>
  );
}
