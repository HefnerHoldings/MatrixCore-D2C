import { useState, useRef, useEffect, useCallback } from "react";
import { X, Mic, MicOff, Clock, Search, FileText, BarChart3, Globe, FolderOpen, Sparkles, ChevronRight, ChevronDown, Volume2, Mail, CheckSquare, Calendar, Check, Loader2, CheckCircle2, AlertCircle, ArrowRight, TrendingUp, List, Table2, RefreshCw } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CoreOrbCanvas, type OrbState } from "./CoreOrbCanvas";
import type { ChatMessage } from "./CoreChatPanel";
import type { CoreAction } from "./useCoreActions";
import { isSkillAction, getSkillLabel } from "./useCoreActions";
import type { StopRecordingResult, VoiceError } from "./useCoreVoice";

export type WorkPhase = "idle" | "receiving" | "searching" | "analyzing" | "formulating" | "complete" | "error";

export interface WorkspaceTask {
  id: string;
  type: string;
  topic: string;
  status: "pending" | "running" | "completed" | "failed";
  phase: WorkPhase;
  progress: number;
  result?: any;
  error?: string;
  startedAt: string;
  completedAt?: string;
}

export interface StructuredData {
  type: "table" | "list" | "metrics" | "research";
  title?: string;
  data?: any[];
  summary?: string;
  findings?: { title: string; detail: string; relevance: string; tags?: string[] }[];
  sources?: { url: string; title: string; snippet?: string }[];
  nextSteps?: string[];
}

interface LexiWorkspaceProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  onApprove: (action: CoreAction) => void;
  onReject: (action: CoreAction) => void;
  isLoading: boolean;
  orbState: OrbState;
  amplitude: number;
  isRecording: boolean;
  isSpeaking: boolean;
  onStartRecording: () => Promise<{ success: boolean; error?: VoiceError }>;
  onStopRecording: () => Promise<StopRecordingResult>;
  onVoiceResult: (result: StopRecordingResult) => void;
  onStopSpeaking: () => void;
  userName?: string;
}

const CAPABILITIES = [
  { icon: FileText, label: "Skriv dokument", desc: "Lag brev, avtaler, rapporter", prompt: "Hjelp meg med å skrive et dokument", voiceKeywords: ["skriv", "dokument", "brev", "avtale", "rapport"] },
  { icon: BarChart3, label: "Lag rapport", desc: "Analyse, KPI-er, dashbord", prompt: "Lag en rapport med nøkkeltall og analyse", voiceKeywords: ["rapport", "analyse", "kpi", "dashbord", "analyser"] },
  { icon: Globe, label: "Research", desc: "Markedsanalyse, konkurrenter", prompt: "Gjør en markedsanalyse for meg", voiceKeywords: ["research", "markedsanalyse", "konkurrent", "marked", "undersøk"] },
  { icon: FolderOpen, label: "Regneark", desc: "Budsjetter, kalkyler, data", prompt: "Hjelp meg med å sette opp et regneark", voiceKeywords: ["regneark", "budsjett", "kalkyle", "data", "spreadsheet"] },
];

function WorkspaceSkillPreview({ action, onApprove, onReject }: { action: CoreAction; onApprove: (a: CoreAction) => void; onReject: (a: CoreAction) => void }) {
  const getIcon = () => {
    switch (action.action) {
      case "create_document": return <FileText className="w-4 h-4" style={{ color: "rgba(100,180,255,0.8)" }} />;
      case "create_email_draft": return <Mail className="w-4 h-4" style={{ color: "rgba(100,220,150,0.8)" }} />;
      case "create_task": return <CheckSquare className="w-4 h-4" style={{ color: "rgba(212,175,55,0.8)" }} />;
      case "create_content": return <Calendar className="w-4 h-4" style={{ color: "rgba(180,140,255,0.8)" }} />;
      default: return null;
    }
  };

  return (
    <div
      className="mt-4 text-left rounded-md p-4 w-full max-w-md mx-auto"
      style={{
        background: "rgba(255,255,255,0.03)",
        border: "1px solid rgba(255,255,255,0.08)",
      }}
      data-testid={`workspace-skill-preview-${action.action}`}
    >
      <div className="flex items-center gap-2 mb-2">
        {getIcon()}
        <span className="text-sm font-medium" style={{ color: "rgba(255,255,255,0.7)" }}>
          {getSkillLabel(action)}
        </span>
        <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "rgba(212,175,55,0.15)", color: "rgba(212,175,55,0.8)" }}>
          Krever godkjenning
        </span>
      </div>

      {action.title && (
        <p className="text-sm font-medium mb-1" style={{ color: "rgba(255,255,255,0.85)" }}>
          {action.title}
        </p>
      )}

      {action.action === "create_email_draft" && (
        <div className="text-xs space-y-0.5 mb-2" style={{ color: "rgba(255,255,255,0.5)" }}>
          {action.to && <p>Til: {action.to}</p>}
          {action.subject && <p>Emne: {action.subject}</p>}
        </div>
      )}

      {action.action === "create_task" && (
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          {action.priority && (
            <span className="text-xs px-1.5 py-0.5 rounded" style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.5)" }}>
              {action.priority}
            </span>
          )}
          {action.assignee && <span className="text-xs" style={{ color: "rgba(255,255,255,0.5)" }}>Tildelt: {action.assignee}</span>}
          {action.dueDate && <span className="text-xs" style={{ color: "rgba(255,255,255,0.5)" }}>Frist: {action.dueDate}</span>}
        </div>
      )}

      {action.action === "create_content" && (
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          {action.channel && (
            <span className="text-xs px-1.5 py-0.5 rounded" style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.5)" }}>
              {action.channel}
            </span>
          )}
          {action.publishDate && <span className="text-xs" style={{ color: "rgba(255,255,255,0.5)" }}>Publisering: {action.publishDate}</span>}
        </div>
      )}

      {(action.content || action.body || action.taskDescription) && (
        <div
          className="text-xs rounded-md p-2 mb-3 max-h-20 overflow-y-auto whitespace-pre-wrap"
          style={{
            background: "rgba(0,0,0,0.2)",
            border: "1px solid rgba(255,255,255,0.04)",
            color: "rgba(255,255,255,0.45)",
          }}
        >
          {(action.content || action.body || action.taskDescription || "").slice(0, 300)}
          {(action.content || action.body || action.taskDescription || "").length > 300 ? "..." : ""}
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          onClick={() => onApprove(action)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors"
          style={{
            background: "rgba(212,175,55,0.15)",
            border: "1px solid rgba(212,175,55,0.3)",
            color: "rgba(212,175,55,0.9)",
          }}
          data-testid={`button-workspace-approve-${action.action}`}
        >
          <Check className="w-3.5 h-3.5" />
          Godkjenn
        </button>
        <button
          onClick={() => onReject(action)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm transition-colors"
          style={{
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
            color: "rgba(255,255,255,0.5)",
          }}
          data-testid={`button-workspace-reject-${action.action}`}
        >
          Avbryt
        </button>
      </div>
    </div>
  );
}

const PHASE_STEPS: { key: WorkPhase; label: string }[] = [
  { key: "receiving", label: "Mottar instruksjon" },
  { key: "searching", label: "Henter data" },
  { key: "analyzing", label: "Analyserer" },
  { key: "formulating", label: "Formulerer svar" },
];

function WorkPhaseIndicator({ phase, progress }: { phase: WorkPhase; progress: number }) {
  if (phase === "idle" || phase === "complete") return null;

  const currentIdx = PHASE_STEPS.findIndex(s => s.key === phase);

  return (
    <div className="w-full max-w-md mx-auto mb-6" data-testid="work-phase-indicator">
      <div className="flex items-center justify-between mb-3">
        {PHASE_STEPS.map((step, idx) => {
          const isActive = step.key === phase;
          const isDone = idx < currentIdx;
          const isFuture = idx > currentIdx;

          return (
            <div key={step.key} className="flex items-center gap-1 flex-1">
              <div className="flex flex-col items-center flex-1">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center mb-1 transition-all duration-500"
                  style={{
                    background: isDone
                      ? "rgba(80,200,180,0.2)"
                      : isActive
                      ? "rgba(212,175,55,0.2)"
                      : "rgba(255,255,255,0.04)",
                    border: `2px solid ${
                      isDone
                        ? "rgba(80,200,180,0.5)"
                        : isActive
                        ? "rgba(212,175,55,0.5)"
                        : "rgba(255,255,255,0.08)"
                    }`,
                    boxShadow: isActive ? "0 0 20px rgba(212,175,55,0.15)" : "none",
                  }}
                  data-testid={`phase-step-${step.key}`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-4 h-4" style={{ color: "rgba(80,200,180,0.8)" }} />
                  ) : isActive ? (
                    <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(212,175,55,0.8)" }} />
                  ) : (
                    <div className="w-2 h-2 rounded-full" style={{ background: "rgba(255,255,255,0.15)" }} />
                  )}
                </div>
                <span
                  className="text-xs text-center whitespace-nowrap"
                  style={{
                    color: isDone
                      ? "rgba(80,200,180,0.7)"
                      : isActive
                      ? "rgba(212,175,55,0.8)"
                      : "rgba(255,255,255,0.25)",
                  }}
                >
                  {step.label}
                </span>
              </div>
              {idx < PHASE_STEPS.length - 1 && (
                <div
                  className="h-0.5 flex-1 mx-1 rounded-full mb-5"
                  style={{
                    background: isDone
                      ? "rgba(80,200,180,0.3)"
                      : "rgba(255,255,255,0.06)",
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="h-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.04)" }}>
        <div
          className="h-full rounded-full transition-all duration-700 ease-out"
          style={{
            width: `${progress}%`,
            background: phase === "error"
              ? "rgba(220,80,80,0.6)"
              : "linear-gradient(90deg, rgba(212,175,55,0.6), rgba(80,200,180,0.6))",
          }}
        />
      </div>
    </div>
  );
}

function StructuredResultView({ data }: { data: StructuredData }) {
  const [expanded, setExpanded] = useState(true);

  if (data.type === "research") {
    return (
      <div
        className="w-full max-w-lg mx-auto mb-4 rounded-md overflow-hidden"
        style={{
          background: "rgba(255,255,255,0.02)",
          border: "1px solid rgba(255,255,255,0.06)",
        }}
        data-testid="structured-result-research"
      >
        {data.summary && (
          <div className="px-4 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <p className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.7)" }}>
              {data.summary}
            </p>
          </div>
        )}

        {data.findings && data.findings.length > 0 && (
          <div className="px-4 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <button
              className="flex items-center gap-1.5 mb-2 text-xs font-medium"
              onClick={() => setExpanded(!expanded)}
              style={{ color: "rgba(255,255,255,0.5)" }}
              data-testid="button-toggle-findings"
            >
              {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              Funn ({data.findings.length})
            </button>
            {expanded && (
              <div className="space-y-2">
                {data.findings.map((f, i) => (
                  <div
                    key={i}
                    className="flex gap-2 p-2 rounded-md"
                    style={{ background: "rgba(255,255,255,0.02)" }}
                    data-testid={`finding-${i}`}
                  >
                    <div
                      className="w-1.5 rounded-full shrink-0 mt-1"
                      style={{
                        background: f.relevance === "high"
                          ? "rgba(80,200,180,0.6)"
                          : f.relevance === "medium"
                          ? "rgba(249,200,80,0.5)"
                          : "rgba(255,255,255,0.15)",
                        height: "calc(100% - 4px)",
                        minHeight: 12,
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.8)" }}>
                        {f.title}
                      </p>
                      <p className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.45)" }}>
                        {f.detail}
                      </p>
                      {f.tags && f.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {f.tags.map((tag, ti) => (
                            <span
                              key={ti}
                              className="px-1.5 py-0.5 rounded text-xs"
                              style={{
                                background: "rgba(255,255,255,0.04)",
                                color: "rgba(255,255,255,0.35)",
                                fontSize: 10,
                              }}
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {data.sources && data.sources.length > 0 && (
          <div className="px-4 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <p className="text-xs font-medium mb-1.5" style={{ color: "rgba(255,255,255,0.4)" }}>
              Kilder ({data.sources.length})
            </p>
            <div className="space-y-1">
              {data.sources.slice(0, 5).map((s, i) => (
                <a
                  key={i}
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-xs truncate transition-colors"
                  style={{ color: "rgba(100,180,255,0.6)" }}
                  data-testid={`source-link-${i}`}
                >
                  {s.title || s.url}
                </a>
              ))}
            </div>
          </div>
        )}

        {data.nextSteps && data.nextSteps.length > 0 && (
          <div className="px-4 py-3">
            <p className="text-xs font-medium mb-1.5" style={{ color: "rgba(255,255,255,0.4)" }}>
              Anbefalte neste steg
            </p>
            <div className="space-y-1">
              {data.nextSteps.map((step, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <ArrowRight className="w-3 h-3 mt-0.5 shrink-0" style={{ color: "rgba(212,175,55,0.5)" }} />
                  <span className="text-xs" style={{ color: "rgba(255,255,255,0.55)" }}>{step}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (data.type === "metrics" && data.data) {
    return (
      <div
        className="w-full max-w-lg mx-auto mb-4 rounded-md overflow-hidden"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}
        data-testid="structured-result-metrics"
      >
        {data.title && (
          <div className="px-4 py-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <div className="flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" style={{ color: "rgba(212,175,55,0.5)" }} />
              <span className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.6)" }}>{data.title}</span>
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-px" style={{ background: "rgba(255,255,255,0.04)" }}>
          {data.data.map((metric: any, i: number) => (
            <div key={i} className="px-4 py-3" style={{ background: "rgba(10,13,20,0.95)" }}>
              <p className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>{metric.label}</p>
              <p className="text-lg font-light mt-0.5" style={{ color: "rgba(255,255,255,0.85)" }}>{metric.value}</p>
              {metric.change && (
                <p className="text-xs mt-0.5" style={{ color: metric.change.startsWith("+") ? "rgba(80,200,180,0.7)" : "rgba(220,80,80,0.7)" }}>
                  {metric.change}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (data.type === "table" && data.data && data.data.length > 0) {
    const columns = Object.keys(data.data[0]);
    return (
      <div
        className="w-full max-w-lg mx-auto mb-4 rounded-md overflow-hidden"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}
        data-testid="structured-result-table"
      >
        {data.title && (
          <div className="px-4 py-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <div className="flex items-center gap-1.5">
              <Table2 className="w-3.5 h-3.5" style={{ color: "rgba(212,175,55,0.5)" }} />
              <span className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.6)" }}>{data.title}</span>
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                {columns.map(col => (
                  <th key={col} className="px-3 py-2 text-left font-medium" style={{ color: "rgba(255,255,255,0.45)" }}>
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.data.map((row: any, i: number) => (
                <tr key={i} style={{ borderBottom: "1px solid rgba(255,255,255,0.03)" }}>
                  {columns.map(col => (
                    <td key={col} className="px-3 py-2" style={{ color: "rgba(255,255,255,0.6)" }}>
                      {String(row[col] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (data.type === "list" && data.data) {
    return (
      <div
        className="w-full max-w-lg mx-auto mb-4 rounded-md overflow-hidden"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}
        data-testid="structured-result-list"
      >
        {data.title && (
          <div className="px-4 py-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <div className="flex items-center gap-1.5">
              <List className="w-3.5 h-3.5" style={{ color: "rgba(212,175,55,0.5)" }} />
              <span className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.6)" }}>{data.title}</span>
            </div>
          </div>
        )}
        <div className="px-4 py-2 space-y-1.5">
          {data.data.map((item: any, i: number) => (
            <div key={i} className="flex items-start gap-2">
              <div className="w-1.5 h-1.5 rounded-full mt-1 shrink-0" style={{ background: "rgba(212,175,55,0.4)" }} />
              <span className="text-xs" style={{ color: "rgba(255,255,255,0.6)" }}>
                {typeof item === "string" ? item : JSON.stringify(item)}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return null;
}

function BackgroundTaskList({ tasks, onViewResult }: { tasks: WorkspaceTask[]; onViewResult: (task: WorkspaceTask) => void }) {
  if (tasks.length === 0) return null;

  return (
    <div
      className="w-full max-w-md mx-auto mb-4"
      data-testid="background-task-list"
    >
      <p className="text-xs font-medium mb-2" style={{ color: "rgba(255,255,255,0.4)" }}>
        Bakgrunnsoppgaver
      </p>
      <div className="space-y-1.5">
        {tasks.map(task => (
          <div
            key={task.id}
            className="flex items-center gap-2 px-3 py-2 rounded-md"
            style={{
              background: "rgba(255,255,255,0.02)",
              border: "1px solid rgba(255,255,255,0.04)",
            }}
            data-testid={`bg-task-${task.id}`}
          >
            {task.status === "running" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: "rgba(212,175,55,0.6)" }} />
            ) : task.status === "completed" ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(80,200,180,0.7)" }} />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(220,80,80,0.7)" }} />
            )}
            <div className="flex-1 min-w-0">
              <p className="text-xs truncate" style={{ color: "rgba(255,255,255,0.6)" }}>
                {task.topic}
              </p>
              <p className="text-xs" style={{ color: "rgba(255,255,255,0.25)" }}>
                {task.status === "running"
                  ? PHASE_STEPS.find(s => s.key === task.phase)?.label || "Arbeider..."
                  : task.status === "completed"
                  ? "Fullfort"
                  : "Feilet"}
              </p>
            </div>
            {task.status === "completed" && task.result && (
              <button
                onClick={() => onViewResult(task)}
                className="text-xs px-2 py-1 rounded-md shrink-0"
                style={{
                  background: "rgba(80,200,180,0.1)",
                  color: "rgba(80,200,180,0.7)",
                  border: "1px solid rgba(80,200,180,0.15)",
                }}
                data-testid={`button-view-result-${task.id}`}
              >
                Vis resultat
              </button>
            )}
            {task.status === "running" && (
              <div className="w-16 h-1 rounded-full overflow-hidden shrink-0" style={{ background: "rgba(255,255,255,0.04)" }}>
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${task.progress}%`,
                    background: "rgba(212,175,55,0.5)",
                  }}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function LexiWorkspace({
  open,
  onClose,
  messages,
  onApprove,
  onReject,
  isLoading,
  orbState,
  amplitude,
  isRecording,
  isSpeaking,
  onStartRecording,
  onStopRecording,
  onVoiceResult,
  onStopSpeaking,
  userName,
}: LexiWorkspaceProps) {
  const [historyOpen, setHistoryOpen] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeTranscript, setActiveTranscript] = useState<string | null>(null);
  const [workPhase, setWorkPhase] = useState<WorkPhase>("idle");
  const [workProgress, setWorkProgress] = useState(0);
  const [structuredResults, setStructuredResults] = useState<StructuredData[]>([]);
  const [backgroundTasks, setBackgroundTasks] = useState<WorkspaceTask[]>([]);
  const [showResults, setShowResults] = useState(false);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;

    const handleTaskStarted = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.taskId) {
        setBackgroundTasks(prev => [...prev, {
          id: detail.taskId,
          type: detail.agentType || "market_trend",
          topic: detail.topic || "Research",
          status: "running",
          phase: "searching",
          progress: 10,
          startedAt: new Date().toISOString(),
        }]);
      }
    };

    const handleStructuredData = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.data && Array.isArray(detail.data)) {
        setStructuredResults(prev => [...detail.data, ...prev]);
        setShowResults(true);
      }
    };

    window.addEventListener("workspace-task-started", handleTaskStarted);
    window.addEventListener("workspace-structured-data", handleStructuredData);
    return () => {
      window.removeEventListener("workspace-task-started", handleTaskStarted);
      window.removeEventListener("workspace-structured-data", handleStructuredData);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const fetchTasks = async () => {
      try {
        const resp = await fetch("/api/core/workspace/tasks", { credentials: "include" });
        if (!resp.ok) return;
        const { tasks } = await resp.json();
        if (tasks && Array.isArray(tasks)) {
          setBackgroundTasks(prev => {
            const existingIds = new Set(prev.map(t => t.id));
            const merged = [...prev];
            for (const serverTask of tasks) {
              const idx = merged.findIndex(t => t.id === serverTask.id);
              if (idx >= 0) {
                const wasRunning = merged[idx].status === "running";
                merged[idx] = serverTask;
                if (wasRunning && serverTask.status === "completed") {
                  setWorkPhase("complete");
                  setWorkProgress(100);
                }
              } else if (!existingIds.has(serverTask.id)) {
                merged.push(serverTask);
              }
            }
            return merged;
          });
        }
      } catch (err) {
        console.warn("[Workspace] Failed to fetch tasks:", err);
      }
    };

    fetchTasks();

    const runningTasks = backgroundTasks.filter(t => t.status === "running");
    if (runningTasks.length === 0) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    if (pollTimerRef.current) return;

    pollTimerRef.current = setInterval(fetchTasks, 3000);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [open, backgroundTasks]);

  useEffect(() => {
    if (isLoading) {
      setWorkPhase("receiving");
      setWorkProgress(10);
      const t1 = setTimeout(() => { setWorkPhase("searching"); setWorkProgress(25); }, 800);
      const t2 = setTimeout(() => { setWorkPhase("analyzing"); setWorkProgress(50); }, 2000);
      const t3 = setTimeout(() => { setWorkPhase("formulating"); setWorkProgress(75); }, 3500);
      return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    } else if (workPhase !== "idle" && workPhase !== "complete" && workPhase !== "error") {
      setWorkPhase("complete");
      setWorkProgress(100);
      const t = setTimeout(() => { setWorkPhase("idle"); setWorkProgress(0); }, 2000);
      return () => clearTimeout(t);
    }
  }, [isLoading]);

  const [micError, setMicError] = useState<string | null>(null);

  const handleMicToggle = useCallback(async () => {
    setMicError(null);
    if (isRecording) {
      const result = await onStopRecording();
      if (result.text && result.text.trim()) {
        setActiveTranscript(result.text.trim());

        const lower = result.text.trim().toLowerCase();
        const matchedCap = CAPABILITIES.find(c =>
          c.voiceKeywords.some(kw => lower.includes(kw))
        );
        if (matchedCap) {
          setWorkPhase("receiving");
          setWorkProgress(5);
        }
      }
      onVoiceResult(result);
    } else {
      setActiveTranscript(null);
      if (isSpeaking) onStopSpeaking();
      const startResult = await onStartRecording();
      if (!startResult.success) {
        setMicError(startResult.error?.message || "Kunne ikke starte mikrofonen.");
      }
    }
  }, [isRecording, isSpeaking, onStartRecording, onStopRecording, onVoiceResult, onStopSpeaking]);

  const handleCapabilityClick = useCallback(async (capability: typeof CAPABILITIES[number]) => {
    setWorkPhase("receiving");
    setWorkProgress(5);

    if (capability.label === "Research") {
      try {
        const resp = await fetch("/api/core/workspace/research", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            topic: "Generell markedsanalyse",
            agentType: "market_trend",
            background: true,
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.taskId) {
            setBackgroundTasks(prev => {
              if (prev.some(t => t.id === data.taskId)) return prev;
              return [...prev, {
                id: data.taskId,
                type: "market_trend",
                topic: "Generell markedsanalyse",
                status: "running",
                phase: "searching",
                progress: 20,
                startedAt: new Date().toISOString(),
              }];
            });
          }
        }
      } catch (err) {
        console.warn("[Workspace] Research request failed:", err);
      }
    }

    onVoiceResult({ text: capability.prompt });
  }, [onVoiceResult]);

  const handleViewTaskResult = useCallback((task: WorkspaceTask) => {
    if (task.result) {
      setStructuredResults(prev => [{
        type: "research",
        summary: task.result.summary,
        findings: task.result.findings,
        sources: task.result.sources,
        nextSteps: task.result.nextSteps,
      }, ...prev]);
      setShowResults(true);
    }
  }, []);

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const lastUser = [...messages].reverse().find((m) => m.role === "user");

  const statusText = isRecording
    ? "Lytter..."
    : isSpeaking
    ? "Lexi snakker..."
    : isLoading
    ? "Behandler..."
    : messages.length === 0
    ? "Trykk mikrofonen for å starte"
    : "Klar for neste kommando";

  const greeting = userName
    ? `Hei ${userName.split(" ")[0]}`
    : "Hei";

  const conversationGroups = groupByDate(messages);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[9998] flex"
      style={{
        background: "linear-gradient(135deg, #0a0d14 0%, #0d1117 30%, #0f1520 60%, #0a0f18 100%)",
      }}
      data-testid="lexi-workspace"
    >
      <div
        className="flex flex-col border-r h-full transition-all duration-300 overflow-hidden"
        style={{
          width: historyOpen ? 320 : 0,
          minWidth: historyOpen ? 320 : 0,
          borderColor: "rgba(255,255,255,0.06)",
          background: "rgba(0,0,0,0.3)",
        }}
      >
        {historyOpen && (
          <>
            <div className="flex items-center justify-between gap-2 px-4 py-4">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "rgba(212,175,55,0.15)" }}>
                  <Sparkles className="w-3.5 h-3.5" style={{ color: "#d4af37" }} />
                </div>
                <span className="font-semibold text-sm text-white/90">Lexi</span>
              </div>
              <button
                onClick={() => setHistoryOpen(false)}
                className="p-1 rounded-md transition-colors"
                style={{ color: "rgba(255,255,255,0.4)" }}
                data-testid="button-collapse-history"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 pb-3">
              <div
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm"
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  color: "rgba(255,255,255,0.35)",
                }}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Sok i samtaler...</span>
              </div>
            </div>

            <ScrollArea className="flex-1">
              <div className="px-3 pb-4">
                {backgroundTasks.length > 0 && (
                  <div className="mb-4">
                    <p className="px-2 mb-1.5 text-xs font-medium" style={{ color: "rgba(212,175,55,0.5)" }}>
                      Aktive oppgaver
                    </p>
                    {backgroundTasks.map(task => (
                      <div
                        key={task.id}
                        className="px-2 py-2 rounded-md mb-0.5 text-sm flex items-center gap-2"
                        style={{ color: "rgba(255,255,255,0.6)" }}
                        data-testid={`sidebar-task-${task.id}`}
                      >
                        {task.status === "running" ? (
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" style={{ color: "rgba(212,175,55,0.5)" }} />
                        ) : task.status === "completed" ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0" style={{ color: "rgba(80,200,180,0.6)" }} />
                        ) : (
                          <AlertCircle className="w-3 h-3 shrink-0" style={{ color: "rgba(220,80,80,0.6)" }} />
                        )}
                        <span className="truncate">{task.topic.slice(0, 40)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {conversationGroups.map(({ label, items }) => (
                  <div key={label} className="mb-4">
                    <p className="px-2 mb-1.5 text-xs font-medium" style={{ color: "rgba(255,255,255,0.3)" }}>
                      {label}
                    </p>
                    {items.map((msg) => (
                      <div
                        key={msg.id}
                        className="px-2 py-2 rounded-md mb-0.5 cursor-pointer transition-colors text-sm truncate"
                        style={{ color: "rgba(255,255,255,0.6)" }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.04)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        data-testid={`history-item-${msg.id}`}
                      >
                        {msg.content.slice(0, 50)}{msg.content.length > 50 ? "..." : ""}
                      </div>
                    ))}
                  </div>
                ))}
                {messages.length === 0 && backgroundTasks.length === 0 && (
                  <p className="px-2 py-8 text-center text-xs" style={{ color: "rgba(255,255,255,0.2)" }}>
                    Ingen samtaler ennå
                  </p>
                )}
              </div>
            </ScrollArea>
          </>
        )}
      </div>

      <div className="flex-1 flex flex-col items-center relative overflow-hidden">
        <div className="absolute top-4 right-4 flex items-center gap-2">
          {!historyOpen && (
            <button
              onClick={() => setHistoryOpen(true)}
              className="p-2 rounded-md transition-colors"
              style={{ color: "rgba(255,255,255,0.4)", background: "rgba(255,255,255,0.04)" }}
              data-testid="button-expand-history"
            >
              <Clock className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={onClose}
            className="p-2 rounded-md transition-colors"
            style={{ color: "rgba(255,255,255,0.4)", background: "rgba(255,255,255,0.04)" }}
            data-testid="button-close-workspace"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center w-full max-w-2xl px-6 overflow-y-auto">
          <div className="relative mb-6" style={{ width: 200, height: 200 }}>
            <div
              className="absolute inset-0 rounded-full"
              style={{
                background: "radial-gradient(circle, rgba(15,10,40,0.2) 0%, rgba(10,5,30,0.35) 50%, rgba(5,2,20,0.5) 100%)",
                backdropFilter: "blur(12px)",
                WebkitBackdropFilter: "blur(12px)",
                border: "1px solid rgba(120,160,255,0.08)",
                boxShadow: isRecording
                  ? "0 0 60px rgba(80,200,180,0.3), 0 0 120px rgba(80,200,180,0.15), inset 0 0 40px rgba(80,200,180,0.08)"
                  : isSpeaking
                  ? "0 0 50px rgba(100,180,255,0.25), 0 0 100px rgba(180,140,255,0.1), inset 0 0 30px rgba(140,120,255,0.08)"
                  : isLoading
                  ? "0 0 40px rgba(200,180,100,0.2), 0 0 80px rgba(200,180,100,0.1), inset 0 0 25px rgba(200,180,100,0.06)"
                  : "0 0 30px rgba(100,140,255,0.15), inset 0 0 20px rgba(100,140,255,0.06)",
                transition: "box-shadow 0.8s ease",
              }}
            />
            <CoreOrbCanvas
              state={orbState}
              amplitude={amplitude}
              size={200}
              className="absolute inset-0 rounded-full"
            />
            {isRecording && (
              <div
                className="absolute -bottom-1 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1 rounded-full"
                style={{
                  background: "rgba(220,50,50,0.2)",
                  border: "1px solid rgba(220,50,50,0.3)",
                }}
              >
                <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse dark:bg-red-500" />
                <span className="text-xs font-medium text-red-400">REC</span>
              </div>
            )}
          </div>

          {(isLoading || (workPhase !== "idle" && workPhase !== "complete")) && (
            <WorkPhaseIndicator phase={workPhase} progress={workProgress} />
          )}

          {!isLoading && !isRecording && !isSpeaking && messages.length === 0 && (
            <div className="text-center mb-8">
              <h1 className="text-3xl font-light mb-2" style={{ color: "rgba(255,255,255,0.9)" }}>
                {greeting}
              </h1>
              <p className="text-base" style={{ color: "rgba(255,255,255,0.4)" }}>
                Hva kan jeg hjelpe deg med i dag?
              </p>
            </div>
          )}

          {(isRecording || activeTranscript) && (
            <div className="text-center mb-4 max-w-md">
              {isRecording && (
                <p className="text-lg font-light animate-pulse" style={{ color: "rgba(80,200,180,0.9)" }}>
                  {statusText}
                </p>
              )}
              {activeTranscript && !isRecording && (
                <p className="text-sm italic" style={{ color: "rgba(255,255,255,0.5)" }}>
                  &ldquo;{activeTranscript}&rdquo;
                </p>
              )}
            </div>
          )}

          {isLoading && (
            <div className="text-center mb-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="flex gap-1">
                  <div className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: "rgba(80,200,180,0.6)" }} />
                  <div className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: "rgba(80,200,180,0.6)", animationDelay: "0.1s" }} />
                  <div className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: "rgba(80,200,180,0.6)", animationDelay: "0.2s" }} />
                </div>
              </div>
              <p className="text-sm" style={{ color: "rgba(255,255,255,0.4)" }}>
                {statusText}
              </p>
            </div>
          )}

          {isSpeaking && lastAssistant && (
            <div className="text-center mb-4 max-w-lg">
              <div className="flex items-center justify-center gap-2 mb-2">
                <Volume2 className="w-4 h-4" style={{ color: "rgba(100,180,255,0.7)" }} />
                <p className="text-xs font-medium" style={{ color: "rgba(100,180,255,0.7)" }}>
                  Lexi snakker
                </p>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.7)" }}>
                {lastAssistant.content}
              </p>
            </div>
          )}

          {!isLoading && !isRecording && !isSpeaking && lastAssistant && messages.length > 0 && (
            <div className="text-center mb-6 max-w-lg">
              <p className="text-base leading-relaxed" style={{ color: "rgba(255,255,255,0.75)" }}>
                {lastAssistant.content}
              </p>
              {lastUser?.isVoice && (
                <p className="text-xs mt-2 italic" style={{ color: "rgba(255,255,255,0.3)" }}>
                  Du sa: &ldquo;{lastUser.content}&rdquo;
                </p>
              )}
              {lastAssistant.actions?.filter(isSkillAction).map((action, i) => (
                <WorkspaceSkillPreview key={i} action={action} onApprove={onApprove} onReject={onReject} />
              ))}
            </div>
          )}

          {structuredResults.length > 0 && (
            <div className="w-full mb-4">
              {!showResults ? (
                <button
                  onClick={() => setShowResults(true)}
                  className="flex items-center gap-1.5 mx-auto text-xs transition-colors"
                  style={{ color: "rgba(80,200,180,0.6)" }}
                  data-testid="button-show-results"
                >
                  <BarChart3 className="w-3 h-3" />
                  <span>Vis strukturerte resultater ({structuredResults.length})</span>
                </button>
              ) : (
                <div>
                  <button
                    onClick={() => setShowResults(false)}
                    className="flex items-center gap-1.5 mx-auto text-xs mb-3 transition-colors"
                    style={{ color: "rgba(255,255,255,0.35)" }}
                    data-testid="button-hide-results"
                  >
                    <ChevronDown className="w-3 h-3" />
                    <span>Skjul resultater</span>
                  </button>
                  {structuredResults.map((result, idx) => (
                    <StructuredResultView key={idx} data={result} />
                  ))}
                </div>
              )}
            </div>
          )}

          <BackgroundTaskList tasks={backgroundTasks} onViewResult={handleViewTaskResult} />

          {messages.length === 0 && !isRecording && !isLoading && !isSpeaking && (
            <div className="flex flex-col items-center gap-3 w-full max-w-md mt-2">
              <div className="grid grid-cols-2 gap-2 w-full max-w-sm">
                {CAPABILITIES.map(({ icon: Icon, label, desc }) => (
                  <button
                    key={label}
                    onClick={() => handleCapabilityClick(CAPABILITIES.find(c => c.label === label)!)}
                    className="flex items-center gap-2.5 p-3 rounded-md text-left transition-all"
                    style={{
                      background: "rgba(255,255,255,0.02)",
                      border: "1px solid rgba(255,255,255,0.04)",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "rgba(255,255,255,0.05)";
                      e.currentTarget.style.borderColor = "rgba(212,175,55,0.15)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "rgba(255,255,255,0.02)";
                      e.currentTarget.style.borderColor = "rgba(255,255,255,0.04)";
                    }}
                    data-testid={`capability-btn-${label}`}
                  >
                    <div
                      className="w-7 h-7 rounded-md flex items-center justify-center shrink-0"
                      style={{ background: "rgba(212,175,55,0.08)" }}
                    >
                      <Icon className="w-3.5 h-3.5" style={{ color: "rgba(212,175,55,0.5)" }} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.5)" }}>
                        {label}
                      </p>
                      <p className="text-xs" style={{ color: "rgba(255,255,255,0.2)" }}>
                        {desc}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
              <p className="text-xs" style={{ color: "rgba(255,255,255,0.2)" }}>
                Si hva du trenger, eller klikk en oppgave
              </p>
            </div>
          )}
        </div>

        <div className="w-full max-w-md px-6 pb-8">
          <div className="flex items-center justify-center gap-4">
            <button
              onClick={handleMicToggle}
              disabled={isLoading}
              className="relative group"
              data-testid="button-workspace-mic"
            >
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center transition-all duration-300"
                style={{
                  background: isRecording
                    ? "rgba(220,50,50,0.2)"
                    : "rgba(212,175,55,0.12)",
                  border: isRecording
                    ? "2px solid rgba(220,50,50,0.4)"
                    : "2px solid rgba(212,175,55,0.25)",
                  boxShadow: isRecording
                    ? "0 0 30px rgba(220,50,50,0.2), inset 0 0 15px rgba(220,50,50,0.1)"
                    : "0 0 20px rgba(212,175,55,0.1)",
                  opacity: isLoading ? 0.4 : 1,
                  cursor: isLoading ? "not-allowed" : "pointer",
                }}
              >
                {isRecording ? (
                  <MicOff className="w-6 h-6" style={{ color: "rgba(220,100,100,0.9)" }} />
                ) : (
                  <Mic className="w-6 h-6" style={{ color: "rgba(212,175,55,0.8)" }} />
                )}
              </div>
              {isRecording && (
                <>
                  <div
                    className="absolute inset-0 rounded-full animate-ping"
                    style={{ background: "rgba(220,50,50,0.08)", animationDuration: "2s" }}
                  />
                  <div
                    className="absolute -inset-2 rounded-full animate-pulse"
                    style={{ border: "1px solid rgba(220,50,50,0.15)", animationDuration: "1.5s" }}
                  />
                </>
              )}
            </button>
          </div>
          <p className="text-center text-xs mt-3" style={{ color: "rgba(255,255,255,0.25)" }}>
            {isRecording ? "Trykk for å stoppe" : isLoading ? "Vennligst vent..." : "Trykk for å snakke"}
          </p>
          {micError && (
            <p className="text-center text-xs mt-2 max-w-xs mx-auto" style={{ color: "rgba(220,80,80,0.8)" }} data-testid="text-mic-error">
              {micError}
            </p>
          )}
        </div>

        {messages.length > 0 && (
          <div className="absolute bottom-24 left-1/2 -translate-x-1/2 w-full max-w-md px-6">
            <button
              onClick={() => {
                const transcriptEl = document.getElementById("lexi-transcript");
                if (transcriptEl) transcriptEl.classList.toggle("hidden");
              }}
              className="flex items-center gap-1.5 mx-auto text-xs transition-colors"
              style={{ color: "rgba(255,255,255,0.3)" }}
              data-testid="button-toggle-transcript"
            >
              <ChevronRight className="w-3 h-3" />
              <span>Vis full samtale ({messages.length} meldinger)</span>
            </button>
          </div>
        )}
      </div>

      {messages.length > 0 && (
        <div
          id="lexi-transcript"
          className="hidden fixed inset-x-0 bottom-0 z-[9999]"
          style={{
            maxHeight: "40vh",
            background: "rgba(10,13,20,0.95)",
            borderTop: "1px solid rgba(255,255,255,0.06)",
            backdropFilter: "blur(20px)",
          }}
        >
          <div className="flex items-center justify-between px-6 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
            <p className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.5)" }}>
              Samtalelogg
            </p>
            <button
              onClick={() => document.getElementById("lexi-transcript")?.classList.add("hidden")}
              className="p-1"
              style={{ color: "rgba(255,255,255,0.3)" }}
              data-testid="button-hide-transcript"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <ScrollArea className="max-h-[calc(40vh-44px)]">
            <div ref={scrollRef} className="px-6 py-3 space-y-3">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                  data-testid={`transcript-msg-${msg.id}`}
                >
                  <div
                    className="max-w-[70%] rounded-md px-3 py-2 text-sm"
                    style={{
                      background: msg.role === "user" ? "rgba(80,200,180,0.1)" : "rgba(255,255,255,0.04)",
                      border: `1px solid ${msg.role === "user" ? "rgba(80,200,180,0.15)" : "rgba(255,255,255,0.06)"}`,
                      color: msg.role === "user" ? "rgba(80,200,180,0.9)" : "rgba(255,255,255,0.7)",
                    }}
                  >
                    <p>{msg.content}</p>
                    <p className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.2)" }}>
                      {msg.timestamp.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
                      {msg.isVoice ? " · Stemme" : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  );
}

function groupByDate(messages: ChatMessage[]): { label: string; items: ChatMessage[] }[] {
  const userMsgs = messages.filter((m) => m.role === "user");
  if (userMsgs.length === 0) return [];

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 86400000);
  const weekAgo = new Date(today.getTime() - 7 * 86400000);

  const groups: Record<string, ChatMessage[]> = {};

  for (const msg of userMsgs) {
    const d = msg.timestamp;
    let label: string;
    if (d >= today) label = "I dag";
    else if (d >= yesterday) label = "I gar";
    else if (d >= weekAgo) label = "Denne uken";
    else label = "Tidligere";

    if (!groups[label]) groups[label] = [];
    groups[label].push(msg);
  }

  const order = ["I dag", "I gar", "Denne uken", "Tidligere"];
  return order.filter((l) => groups[l]).map((l) => ({ label: l, items: groups[l] }));
}
