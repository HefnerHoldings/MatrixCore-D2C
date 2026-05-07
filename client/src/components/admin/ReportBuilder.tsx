import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  FileText, Plus, RefreshCw, Trash2, ArrowLeft, Loader2, Send,
  TrendingUp, TrendingDown, ShoppingCart, Users, Eye, DollarSign,
  Wrench, AlertTriangle, CheckCircle, Info, ChevronRight, Sparkles,
  BarChart3, PieChart as PieChartIcon, Table as TableIcon, 
  MessageSquare, Lightbulb, ArrowRight,
} from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, PieChart, Pie,
  Cell, XAxis, YAxis, Tooltip, CartesianGrid,
} from "recharts";

import { useTranslation } from "react-i18next";
const CHART_COLORS = ["#D4AF37", "#78716c", "#1C1C1C", "#a8a29e", "#d6d3d1", "#57534e", "#b8941f", "#9a7b12"];

interface ReportSummary {
  id: string;
  title: string;
  prompt: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

type CalloutVariant = "info" | "warning" | "success";

interface HeadingBlock { type: "heading"; level?: number; text?: string }
interface TextBlockData { type: "text"; content?: string }
interface KpiRowBlock { type: "kpi_row"; kpis?: Array<{ label: string; value: string | number; change?: number; icon?: string }> }
interface LineChartBlockData { type: "line_chart"; title?: string; data?: Array<{ label: string; value: number }>; dataKey?: string; color?: string }
interface BarChartBlockData { type: "bar_chart"; title?: string; data?: Array<{ label: string; value: number }>; dataKey?: string; color?: string }
interface PieChartBlockData { type: "pie_chart"; title?: string; data?: Array<{ name: string; value: number }> }
interface TableBlockData { type: "table"; title?: string; headers?: string[]; rows?: (string | number)[][] }
interface CalloutBlockData { type: "callout"; variant?: CalloutVariant; title?: string; content?: string }
interface ActionBlockData { type: "action"; label?: string; description?: string; actionType?: string; target?: string }

type KnownBlock =
  | HeadingBlock
  | TextBlockData
  | KpiRowBlock
  | LineChartBlockData
  | BarChartBlockData
  | PieChartBlockData
  | TableBlockData
  | CalloutBlockData
  | ActionBlockData;

type ReportBlock = KnownBlock | { type: string };

interface FullReport extends ReportSummary {
  blocks: ReportBlock[];
}

interface ToolEvent {
  tool: string;
  args?: Record<string, unknown>;
  summary?: string;
}

const ICON_MAP: Record<string, typeof TrendingUp> = {
  revenue: DollarSign,
  orders: ShoppingCart,
  visitors: Users,
  conversion: TrendingUp,
  aov: DollarSign,
};

function KpiBlock({ kpis }: { kpis: Array<{ label: string; value: string | number; change?: number; icon?: string }> }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 my-4" data-testid="block-kpi-row">
      {kpis.map((kpi, i) => {
        const IconComp = ICON_MAP[kpi.icon || "revenue"] || DollarSign;
        const change = kpi.change;
        const isPositive = change != null && change > 0;
        const isNegative = change != null && change < 0;
        return (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            className="bg-white border border-stone-200 p-4"
            data-testid={`card-kpi-${i}`}
          >
            <div className="flex items-center gap-2 mb-2">
              <div className="w-7 h-7 bg-stone-50 flex items-center justify-center">
                <IconComp size={13} className="text-[#D4AF37]" />
              </div>
              <span className="text-[11px] font-medium text-stone-500 uppercase tracking-wide">{kpi.label}</span>
            </div>
            <p className="text-xl font-bold text-stone-900 tabular-nums">{kpi.value}</p>
            {change != null && (
              <div className={`flex items-center gap-1 mt-1 text-xs font-medium ${isPositive ? "text-[#D4AF37]" : isNegative ? "text-stone-500" : "text-stone-400"}`}>
                {isPositive ? <TrendingUp size={12} /> : isNegative ? <TrendingDown size={12} /> : null}
                {change > 0 ? "+" : ""}{change}%
              </div>
            )}
          </motion.div>
        );
      })}
    </div>
  );
}

function LineChartBlock({ title, data, dataKey, color }: { title?: string; data: Array<{ label: string; value: number }>; dataKey?: string; color?: string }) {
  const key = dataKey || "value";
  return (
    <div className="bg-white border border-stone-200 p-5 my-4" data-testid="block-line-chart">
      {title && <h4 className="text-sm font-semibold text-stone-800 mb-3">{title}</h4>}
      <div style={{ height: 220 }}>
        <ResponsiveContainer>
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#78716c" }} />
            <YAxis tick={{ fontSize: 10, fill: "#78716c" }} />
            <Tooltip contentStyle={{ fontSize: 12, border: "1px solid #e7e5e4", borderRadius: 0 }} />
            <Line type="monotone" dataKey={key} stroke={color || "#D4AF37"} strokeWidth={2} dot={{ r: 3 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function BarChartBlock({ title, data, dataKey, color }: { title?: string; data: Array<{ label: string; value: number }>; dataKey?: string; color?: string }) {
  const key = dataKey || "value";
  return (
    <div className="bg-white border border-stone-200 p-5 my-4" data-testid="block-bar-chart">
      {title && <h4 className="text-sm font-semibold text-stone-800 mb-3">{title}</h4>}
      <div style={{ height: 220 }}>
        <ResponsiveContainer>
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#78716c" }} />
            <YAxis tick={{ fontSize: 10, fill: "#78716c" }} />
            <Tooltip contentStyle={{ fontSize: 12, border: "1px solid #e7e5e4", borderRadius: 0 }} />
            <Bar dataKey={key} fill={color || "#D4AF37"} radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function PieChartBlock({ title, data }: { title?: string; data: Array<{ name: string; value: number }> }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="bg-white border border-stone-200 p-5 my-4" data-testid="block-pie-chart">
      {title && <h4 className="text-sm font-semibold text-stone-800 mb-3">{title}</h4>}
      <div className="flex items-center gap-6">
        <div style={{ width: 160, height: 160 }}>
          <ResponsiveContainer>
            <PieChart>
              <Pie data={data} dataKey="value" cx="50%" cy="50%" innerRadius={40} outerRadius={70} paddingAngle={2} stroke="none">
                {data.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
              </Pie>
              <Tooltip formatter={(val: number) => `${val} (${total > 0 ? Math.round((val / total) * 100) : 0}%)`} />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="flex-1 space-y-1.5">
          {data.map((d, i) => (
            <div key={i} className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
                <span className="text-stone-700">{d.name}</span>
              </div>
              <span className="tabular-nums text-stone-500 font-medium">{d.value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function TableBlock({ title, headers, rows }: { title?: string; headers: string[]; rows: (string | number)[][] }) {
  return (
    <div className="bg-white border border-stone-200 p-5 my-4 overflow-x-auto" data-testid="block-table">
      {title && <h4 className="text-sm font-semibold text-stone-800 mb-3">{title}</h4>}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-200">
            {headers.map((h, i) => (
              <th key={i} className={`py-2 px-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-b border-stone-100 hover:bg-stone-50">
              {row.map((cell, ci) => (
                <td key={ci} className={`py-2 px-2 ${ci === 0 ? "text-left text-stone-700 font-medium" : "text-right tabular-nums text-stone-600"} text-[13px]`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CalloutBlock({ type, title, content }: { type: "info" | "warning" | "success"; title?: string; content: string }) {
  const styles = {
    info: { bg: "bg-stone-50 border-stone-200", icon: <Info size={16} className="text-stone-600" />, titleColor: "text-stone-900", textColor: "text-stone-800" },
    warning: { bg: "bg-stone-50 border-stone-200", icon: <AlertTriangle size={16} className="text-stone-500" />, titleColor: "text-stone-800", textColor: "text-stone-700" },
    success: { bg: "bg-stone-50 border-stone-200", icon: <CheckCircle size={16} className="text-[#D4AF37]" />, titleColor: "text-stone-900", textColor: "text-stone-800" },
  };
  const s = styles[type] || styles.info;
  return (
    <div className={`${s.bg} border p-4 my-4`} data-testid={`block-callout-${type}`}>
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex-shrink-0">{s.icon}</div>
        <div>
          {title && <p className={`font-semibold text-sm ${s.titleColor} mb-1`}>{title}</p>}
          <p className={`text-sm ${s.textColor}`}>{content}</p>
        </div>
      </div>
    </div>
  );
}

function ActionBlock({ label, description }: { label: string; description?: string; actionType?: string; target?: string }) {
  return (
    <div className="bg-white border border-stone-200 p-4 my-3 flex items-center justify-between" data-testid="block-action">
      <div>
        <p className="text-sm font-medium text-stone-800">{label}</p>
        {description && <p className="text-xs text-stone-500 mt-0.5">{description}</p>}
      </div>
      <button className="flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-[#1C1C1C] text-xs font-semibold hover:bg-[#b8941f] transition-colors" data-testid="button-action-execute">
        {t("reportBuilder:utfoer")} <ArrowRight size={12} />
      </button>
    </div>
  );
}

function TextBlock({ content }: { content: string }) {
  const paragraphs = content.split("\n").filter(Boolean);
  return (
    <div className="prose prose-sm prose-stone max-w-none my-3" data-testid="block-text">
      {paragraphs.map((p, i) => {
        if (p.startsWith("**") && p.endsWith("**")) {
          return <p key={i} className="font-semibold text-stone-800 text-sm">{p.replace(/\*\*/g, "")}</p>;
        }
        if (p.startsWith("- ")) {
          return <li key={i} className="text-sm text-stone-700 ml-4">{p.substring(2)}</li>;
        }
        return <p key={i} className="text-sm text-stone-700 leading-relaxed">{p.replace(/\*\*(.*?)\*\*/g, "$1")}</p>;
      })}
    </div>
  );
}

function HeadingBlock({ level, text }: { level: number; text: string }) {
  if (level === 1) return <h1 className="text-2xl font-bold text-stone-900 mt-6 mb-2" data-testid="block-heading-1">{text}</h1>;
  if (level === 2) return <h2 className="text-lg font-semibold text-stone-800 mt-5 mb-2 border-b border-stone-200 pb-2" data-testid="block-heading-2">{text}</h2>;
  return <h3 className="text-base font-medium text-stone-700 mt-4 mb-1" data-testid="block-heading-3">{text}</h3>;
}

function isCalloutVariant(v: string): v is CalloutVariant {
  return v === "info" || v === "warning" || v === "success";
}

function BlockRenderer({ block }: { block: ReportBlock }) {
  switch (block.type) {
    case "heading": {
      const b = block as HeadingBlock;
      return <HeadingBlock level={Number(b.level) || 2} text={String(b.text || "")} />;
    }
    case "text": {
      const b = block as TextBlockData;
      return <TextBlock content={String(b.content || "")} />;
    }
    case "kpi_row": {
      const b = block as KpiRowBlock;
      return <KpiBlock kpis={b.kpis || []} />;
    }
    case "line_chart": {
      const b = block as LineChartBlockData;
      return <LineChartBlock title={b.title} data={b.data || []} dataKey={b.dataKey} color={b.color} />;
    }
    case "bar_chart": {
      const b = block as BarChartBlockData;
      return <BarChartBlock title={b.title} data={b.data || []} dataKey={b.dataKey} color={b.color} />;
    }
    case "pie_chart": {
      const b = block as PieChartBlockData;
      return <PieChartBlock title={b.title} data={b.data || []} />;
    }
    case "table": {
      const b = block as TableBlockData;
      return <TableBlock title={b.title} headers={b.headers || []} rows={b.rows || []} />;
    }
    case "callout": {
      const b = block as CalloutBlockData;
      const variant = b.variant && isCalloutVariant(b.variant) ? b.variant : "info";
      return <CalloutBlock type={variant} title={b.title} content={String(b.content || "")} />;
    }
    case "action": {
      const b = block as ActionBlockData;
      return <ActionBlock label={String(b.label || "")} description={b.description} actionType={b.actionType} target={b.target} />;
    }
    default:
      return null;
  }
}

function ToolFeed({ events }: { events: ToolEvent[] }) {
  const TOOL_LABELS: Record<string, string> = {
    report_get_kpis: "Henter KPIer",
    report_get_orders: "Henter ordredata",
    report_get_customers: t("reportBuilder:analysererKunder"),
    report_get_traffic: "Henter trafikkdata",
    report_get_funnel: "Analyserer konverteringstunnel",
    report_get_content_performance: "Henter innholdsytelse",
    report_get_ad_performance: "Henter annonsekampanjer",
    report_get_gsc_data: t("reportBuilder:henterSoekedata"),
    report_web_research: t("reportBuilder:soekerPaaNettet"),
    report_get_customer_intelligence: "Analyserer kundeintelligens",
  };

  if (events.length === 0) return null;

  return (
    <div className="bg-stone-50 border border-stone-200 p-3 mb-4" data-testid="panel-tool-feed">
      <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
        <Wrench size={11} /> {t("reportBuilder:verktoyBrukt")}
      </p>
      <div className="space-y-1">
        {events.map((e, i) => (
          <div key={i} className="flex items-center gap-2 text-xs text-stone-600">
            <CheckCircle size={11} className="text-[#D4AF37] flex-shrink-0" />
            <span>{TOOL_LABELS[e.tool] || e.tool}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ReportView({ report, onBack, onRefresh }: { report: FullReport; onBack: () => void; onRefresh: () => void }) {
  const blocks = (report.blocks || []) as ReportBlock[];
  return (
    <div data-testid="panel-report-view">
      <div className="flex items-center justify-between mb-6">
        <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-800 transition-colors" data-testid="button-back-to-list">
          <ArrowLeft size={14} /> Tilbake til rapporter
        </button>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-stone-400">
            {new Date(report.updatedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
          </span>
          <button
            onClick={onRefresh}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-[#1C1C1C] text-xs font-semibold hover:bg-[#b8941f] transition-colors"
            data-testid="button-refresh-report"
          >
            <RefreshCw size={12} /> Oppdater
          </button>
        </div>
      </div>
      <div className="bg-stone-50 border border-stone-200 px-2 py-1 mb-4 inline-flex items-center gap-1.5">
        <MessageSquare size={11} className="text-stone-400" />
        <span className="text-[11px] text-stone-500 italic">"{report.prompt}"</span>
      </div>
      <div>
        {blocks.map((block, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
            <BlockRenderer block={block} />
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function GeneratingView({ prompt, toolEvents, blocks, isComplete, reportId, onViewReport }: {
  prompt: string;
  toolEvents: ToolEvent[];
  blocks: ReportBlock[];
  isComplete: boolean;
  reportId: string | null;
  onViewReport: (id: string) => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [blocks.length, toolEvents.length]);

  return (
    <div data-testid="panel-generating-view">
      <div className="flex items-center gap-3 mb-4">
        {!isComplete && <Loader2 size={18} className="animate-spin text-[#D4AF37]" />}
        {isComplete && <CheckCircle size={18} className="text-[#D4AF37]" />}
        <div>
          <p className="text-sm font-semibold text-stone-800">
            {isComplete ? t("reportBuilder:rapportFerdig") : t("reportBuilder:generererRapport")}
          </p>
          <p className="text-xs text-stone-500 italic">"{prompt}"</p>
        </div>
      </div>

      <ToolFeed events={toolEvents} />

      <div>
        {blocks.map((block, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            <BlockRenderer block={block} />
          </motion.div>
        ))}
      </div>

      {isComplete && reportId && (
        <div className="mt-6 flex justify-center">
          <button
            onClick={() => onViewReport(reportId)}
            className="flex items-center gap-2 px-4 py-2 bg-[#D4AF37] text-[#1C1C1C] text-sm font-semibold hover:bg-[#b8941f] transition-colors"
            data-testid="button-view-finished-report"
          >
            <FileText size={14} /> Se ferdig rapport
          </button>
        </div>
      )}

      <div ref={endRef} />
    </div>
  );
}

function ReportList({ reports: reportList, onSelect, onDelete }: { reports: ReportSummary[]; onSelect: (id: string) => void; onDelete: (id: string) => void }) {
  if (reportList.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center" data-testid="panel-empty-reports">
        <div className="w-16 h-16 bg-stone-100 flex items-center justify-center mb-4">
          <FileText size={24} className="text-stone-400" />
        </div>
        <p className="text-sm font-medium text-stone-600 mb-1">{t("reportBuilder:ingenRapporterEnnaa")}</p>
        <p className="text-xs text-stone-500 max-w-[280px]">{t("reportBuilder:skrivEnForespoerselOvenforFor")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid="panel-report-list">
      {reportList.map((report) => (
        <motion.div
          key={report.id}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white border border-stone-200 p-4 hover:bg-stone-50 transition-colors cursor-pointer group"
          onClick={() => onSelect(report.id)}
          data-testid={`card-report-${report.id}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <FileText size={14} className="text-[#D4AF37] flex-shrink-0" />
                <h3 className="text-sm font-semibold text-stone-800 truncate">{report.title}</h3>
                <span className={`text-[10px] px-1.5 py-0.5 font-medium ${
                  report.status === "completed" ? "bg-stone-50 text-stone-700" :
                  report.status === "generating" ? "bg-stone-50 text-stone-600" :
                  "bg-stone-100 text-stone-500"
                }`}>
                  {report.status === "completed" ? "Ferdig" : report.status === "generating" ? "Genererer..." : report.status}
                </span>
              </div>
              <p className="text-xs text-stone-500 mt-1 truncate">{report.prompt}</p>
              <p className="text-[10px] text-stone-400 mt-0.5">
                {new Date(report.createdAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
              </p>
            </div>
            <div className="flex items-center gap-2 ml-3">
              <button
                onClick={(e) => { e.stopPropagation(); onDelete(report.id); }}
                className="p-1.5 text-stone-400 hover:text-stone-500 opacity-0 group-hover:opacity-100 transition-all"
                data-testid={`button-delete-report-${report.id}`}
              >
                <Trash2 size={14} />
              </button>
              <ChevronRight size={14} className="text-stone-400" />
            </div>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

type View = "list" | "generating" | "viewing";

export function ReportBuilder() {
  const [view, setView] = useState<View>("list");
  const [prompt, setPrompt] = useState("");
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [toolEvents, setToolEvents] = useState<ToolEvent[]>([]);
  const [blocks, setBlocks] = useState<ReportBlock[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [generatingReportId, setGeneratingReportId] = useState<string | null>(null);
  const [activePrompt, setActivePrompt] = useState("");
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const { data: reportList = [], isLoading } = useQuery<ReportSummary[]>({
    queryKey: ["reports"],
    queryFn: () => apiRequest<ReportSummary[]>("/api/admin/reports"),
  });

  const { data: selectedReport } = useQuery<FullReport>({
    queryKey: ["report", selectedReportId],
    queryFn: () => apiRequest<FullReport>(`/api/admin/reports/${selectedReportId}`),
    enabled: !!selectedReportId && view === "viewing",
  });

  const handleGenerate = useCallback(async (promptText: string, reportId?: string) => {
    if (!promptText.trim()) return;

    setActivePrompt(promptText);
    setView("generating");
    setIsGenerating(true);
    setIsComplete(false);
    setToolEvents([]);
    setBlocks([]);
    setGeneratingReportId(null);

    try {
      const response = await fetch("/api/admin/reports/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ prompt: promptText, reportId }),
      });

      if (!response.ok) {
        throw new Error("Feil ved rapportgenerering");
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error(t("reportBuilder:ingenResponsStroem"));

      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        let currentEvent = "";
        for (const line of lines) {
          if (line.startsWith("event: ")) {
            currentEvent = line.substring(7).trim();
          } else if (line.startsWith("data: ") && currentEvent) {
            try {
              const data = JSON.parse(line.substring(6));
              switch (currentEvent) {
                case "report_start":
                  setGeneratingReportId(data.reportId);
                  break;
                case "tool_start":
                  setToolEvents(prev => [...prev, { tool: data.tool, args: data.args }]);
                  break;
                case "tool_result":
                  setToolEvents(prev =>
                    prev.map((e, i) => i === prev.length - 1 ? { ...e, summary: data.summary } : e)
                  );
                  break;
                case "block":
                  setBlocks(prev => [...prev, data]);
                  break;
                case "report_complete":
                  setGeneratingReportId(data.reportId);
                  setIsComplete(true);
                  setIsGenerating(false);
                  queryClient.invalidateQueries({ queryKey: ["reports"] });
                  break;
                case "error":
                  setIsGenerating(false);
                  break;
                case "done":
                  setIsGenerating(false);
                  setIsComplete(true);
                  break;
              }
            } catch {
            }
            currentEvent = "";
          }
        }
      }
    } catch (err) {
      setIsGenerating(false);
    }
  }, [queryClient]);

  const handleDelete = useCallback(async (id: string) => {
    try {
      await fetch(`/api/admin/reports/${id}`, { method: "DELETE", credentials: "include" });
      queryClient.invalidateQueries({ queryKey: ["reports"] });
    } catch {
    }
  }, [queryClient]);

  const handleRefresh = useCallback(() => {
    if (selectedReport) {
      handleGenerate(selectedReport.prompt, selectedReport.id);
    }
  }, [selectedReport, handleGenerate]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (prompt.trim()) {
      handleGenerate(prompt.trim());
      setPrompt("");
    }
  };

  const SUGGESTIONS = [
    "Ukentlig salgsrapport med trender",
    t("reportBuilder:analyserKundefrafallSiste3Maaneder"),
    t("reportBuilder:trafikkanalyseHvorKommerBesoekendeFra"),
    "Innholdsytelse — hvilke artikler konverterer best?",
    "Annonsekampanjer — ROAS og CPA-analyse",
    "Konverteringstunnel — hvor mister vi kunder?",
  ];

  return (
    <div className="space-y-6" data-testid="panel-report-builder">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900 flex items-center gap-2">
            <Sparkles size={18} className="text-[#D4AF37]" />
            Rapportverkstedet
          </h2>
          <p className="text-sm text-stone-500">{t("reportBuilder:aIGenererteTilpassedeRapporterMed")}</p>
        </div>
      </div>

      {view === "list" && (
        <>
          <form onSubmit={handleSubmit} className="bg-white border border-stone-200 p-4" data-testid="form-new-report">
            <label className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2 block">{t("reportBuilder:nyRapport")}</label>
            <div className="flex gap-2">
              <textarea
                ref={inputRef}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Beskriv rapporten du vil ha... f.eks. 'Ukentlig salgsrapport med trender'"
                className="flex-1 resize-none border border-stone-300 px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/20 min-h-[40px]"
                rows={1}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                data-testid="input-report-prompt"
              />
              <button
                type="submit"
                disabled={!prompt.trim() || isGenerating}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#D4AF37] text-[#1C1C1C] text-sm font-semibold hover:bg-[#b8941f] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                data-testid="button-generate-report"
              >
                <Send size={14} /> Generer
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-3">
              {SUGGESTIONS.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => { setPrompt(s); inputRef.current?.focus(); }}
                  className="px-2 py-1 text-[11px] text-stone-500 bg-stone-50 border border-stone-200 hover:border-[#D4AF37] hover:text-[#D4AF37] transition-colors"
                  data-testid={`button-suggestion-${i}`}
                >
                  <Lightbulb size={10} className="inline mr-1" />{s}
                </button>
              ))}
            </div>
          </form>

          {isLoading ? (
            <div className="py-12 text-center">
              <Loader2 size={20} className="animate-spin text-stone-400 mx-auto" />
              <p className="text-xs text-stone-400 mt-2">{t("reportBuilder:lasterRapporter")}</p>
            </div>
          ) : (
            <ReportList
              reports={reportList}
              onSelect={(id) => { setSelectedReportId(id); setView("viewing"); }}
              onDelete={handleDelete}
            />
          )}
        </>
      )}

      {view === "generating" && (
        <GeneratingView
          prompt={activePrompt || selectedReport?.prompt || ""}
          toolEvents={toolEvents}
          blocks={blocks}
          isComplete={isComplete}
          reportId={generatingReportId}
          onViewReport={(id) => { setSelectedReportId(id); setView("viewing"); }}
        />
      )}

      {view === "viewing" && selectedReport && (
        <ReportView
          report={selectedReport}
          onBack={() => { setSelectedReportId(null); setView("list"); }}
          onRefresh={handleRefresh}
        />
      )}
    </div>
  );
}
