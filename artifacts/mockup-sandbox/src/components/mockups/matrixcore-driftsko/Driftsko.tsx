import { useEffect, useMemo, useState } from "react";
import {
  LayoutDashboard, ShoppingBag, FileText, Megaphone, BarChart3,
  Cpu, Film, Plug, Activity, RefreshCw, AlertTriangle, CheckCircle2, Clock,
  Play, RotateCcw, X, ChevronRight, ChevronDown, Filter, Search,
  ExternalLink, Bell, Sparkles, Database, Mail,
  ListChecks, Zap, Globe, MoreHorizontal,
} from "lucide-react";

const GOLD = "#D4AF37";

type JobStatus = "running" | "queued" | "succeeded" | "failed" | "cancelled";

type BaseJob = {
  id: string;
  type: string;
  status: JobStatus;
  created: string;       // human "for 12 min siden"
  createdMs: number;     // ms ago, for sort
  duration: string;      // "1 m 42 s" or "—"
  cost?: string;
  quality?: number;      // 0-100
  detail?: string;
  source?: string;
};

const VIDEO_JOBS: BaseJob[] = [
  { id: "vrj_82914", type: "Hero · Adriana 32 Premium", status: "running",   created: "for 2 min siden",  createdMs: 2*60_000,   duration: "1 m 42 s", cost: "12,40 kr",  detail: "1080p · 18 s · template Lux-Cinema" },
  { id: "vrj_82912", type: "Story · Sahara Pro 48",      status: "running",   created: "for 4 min siden",  createdMs: 4*60_000,   duration: "3 m 11 s", cost: "21,80 kr",  detail: "9:16 · 22 s · template Premium-Editorial" },
  { id: "vrj_82910", type: "Reel · Påske-retargeting",   status: "queued",    created: "for 6 min siden",  createdMs: 6*60_000,   duration: "—",        cost: "—",         detail: "Venter på render-node 4" },
  { id: "vrj_82908", type: "Reel · Black Week-teaser",   status: "queued",    created: "for 7 min siden",  createdMs: 7*60_000,   duration: "—",        cost: "—",         detail: "Køposisjon 2 av 3" },
  { id: "vrj_82905", type: "Hero · Cleopatra Vertical",  status: "succeeded", created: "for 12 min siden", createdMs: 12*60_000,  duration: "2 m 04 s", cost: "14,90 kr",  detail: "Push til WP og Meta-bibliotek" },
  { id: "vrj_82902", type: "Story · Riviera Standard",   status: "failed",    created: "for 18 min siden", createdMs: 18*60_000,  duration: "0 m 38 s", cost: "3,10 kr",   detail: "Render-node timeout etter 30 s · prøv på nytt" },
  { id: "vrj_82899", type: "Hero · Kampanje-mal",        status: "succeeded", created: "for 24 min siden", createdMs: 24*60_000,  duration: "1 m 51 s", cost: "11,20 kr" },
  { id: "vrj_82895", type: "Reel · Sommer-2026 Var A",   status: "cancelled", created: "for 41 min siden", createdMs: 41*60_000,  duration: "—",        cost: "—",         detail: "Avbrutt av André" },
];

const SCHEDULE_RUNS: BaseJob[] = [
  { id: "srn_47102", type: "Artikkel-blueprint · Solskinns-pleie 2026", status: "running",   created: "for 3 min siden",  createdMs: 3*60_000,  duration: "0 m 48 s", cost: "1,80 kr",   quality: 91, detail: "Fase 3 av 5 · Bilder genereres", source: "blueprint" },
  { id: "srn_47099", type: "Ukerapport · Salg + Marked",                 status: "running",   created: "for 5 min siden",  createdMs: 5*60_000,  duration: "1 m 12 s", cost: "2,40 kr",                detail: "Henter data fra WooCommerce", source: "rapport" },
  { id: "srn_47094", type: "SMS-flow · Vinn-tilbake churn",              status: "queued",    created: "for 8 min siden",  createdMs: 8*60_000,  duration: "—",        cost: "—",                       detail: "Venter på godkjenning fra Hanna", source: "sms" },
  { id: "srn_47089", type: "Artikkel-blueprint · Adriana 32 langtest",   status: "succeeded", created: "for 14 min siden", createdMs: 14*60_000, duration: "3 m 22 s", cost: "4,90 kr",   quality: 88, detail: "Publisert som utkast i WP", source: "blueprint" },
  { id: "srn_47084", type: "Rapport · Beholdningsverdi (kvartal)",       status: "succeeded", created: "for 28 min siden", createdMs: 28*60_000, duration: "0 m 52 s", cost: "1,10 kr",                source: "rapport" },
  { id: "srn_47081", type: "SMS-flow · Velkomst-serie 2",                status: "failed",    created: "for 36 min siden", createdMs: 36*60_000, duration: "0 m 14 s", cost: "0,40 kr",                detail: "Twilio: ugyldig avsender — sjekk integrasjon", source: "sms" },
  { id: "srn_47077", type: "Artikkel-blueprint · Cleopatra-portrett",    status: "succeeded", created: "for 47 min siden", createdMs: 47*60_000, duration: "2 m 41 s", cost: "3,80 kr",   quality: 84, source: "blueprint" },
  { id: "srn_47073", type: "Rapport · Annonse-spend (i går)",            status: "succeeded", created: "for 1 t siden",    createdMs: 60*60_000, duration: "0 m 42 s", cost: "0,90 kr",                source: "rapport" },
];

type SyncSource = {
  id: string;
  name: string;
  kind: string;
  status: JobStatus;
  lastCheck: string;
  lastCheckMs: number;
  items?: string;
  detail?: string;
  icon: React.ElementType;
};

const SYNC_SOURCES: SyncSource[] = [
  { id: "src_woo",     name: "WooCommerce · royaltan.no",      kind: "Produkter & ordrer", status: "running",   lastCheck: "kjører nå",      lastCheckMs: 0,            items: "412 produkter / 87 ordrer", detail: "Inkrementell synk · 64 % ferdig",          icon: ShoppingBag },
  { id: "src_bring",   name: "Bring API",                       kind: "Frakt & sporing",    status: "succeeded", lastCheck: "for 4 min siden", lastCheckMs: 4*60_000,   items: "23 sendinger oppdatert",                                                          icon: Globe },
  { id: "src_klaviyo", name: "Klaviyo",                         kind: "E-post & SMS",       status: "succeeded", lastCheck: "for 11 min siden", lastCheckMs: 11*60_000, items: "1 247 kontakter synkronisert",                                                  icon: Mail },
  { id: "src_meta",    name: "Meta Business",                   kind: "Annonser & innsikt", status: "queued",    lastCheck: "venter",          lastCheckMs: 1,            items: "—",                              detail: "Neste kjøring 14:45",                       icon: Megaphone },
  { id: "src_ga",      name: "Google Analytics 4",              kind: "Trafikk & konv.",    status: "succeeded", lastCheck: "for 28 min siden", lastCheckMs: 28*60_000, items: "Sesjoner i dag: 4 218",                                                          icon: BarChart3 },
  { id: "src_wp",      name: "WordPress · royaltan.no",         kind: "Innhold & medier",   status: "succeeded", lastCheck: "for 42 min siden", lastCheckMs: 42*60_000, items: "184 artikler · 2 318 medier",                                                    icon: FileText },
  { id: "src_strpe",   name: "Stripe",                          kind: "Betaling",           status: "failed",    lastCheck: "for 1 t siden",    lastCheckMs: 60*60_000, items: "—",                              detail: "401 Unauthorized — fornyet API-nøkkel kreves", icon: Database },
];

const STATUS_LABEL: Record<JobStatus, string> = {
  running:   "Kjører",
  queued:    "I kø",
  succeeded: "OK",
  failed:    "Feilet",
  cancelled: "Avbrutt",
};

const STATUS_COLOR: Record<JobStatus, { bg: string; text: string; dot: string }> = {
  running:   { bg: "bg-blue-100",  text: "text-blue-800",  dot: "bg-blue-500"  },
  queued:    { bg: "bg-stone-200", text: "text-stone-800", dot: "bg-stone-500" },
  succeeded: { bg: "bg-green-100", text: "text-green-800", dot: "bg-green-500" },
  failed:    { bg: "bg-red-100",   text: "text-red-800",   dot: "bg-red-500"   },
  cancelled: { bg: "bg-stone-100", text: "text-stone-500", dot: "bg-stone-400" },
};

const STATUS_FILTERS: { id: JobStatus | "all"; label: string }[] = [
  { id: "all",       label: "Alle" },
  { id: "running",   label: "Kjører" },
  { id: "queued",    label: "I kø" },
  { id: "failed",    label: "Feilet" },
  { id: "succeeded", label: "OK" },
  { id: "cancelled", label: "Avbrutt" },
];

const NAV: { id: string; label: string; icon: React.ElementType; badge?: number; group?: string; active?: boolean; section?: boolean }[] = [
  { id: "dash",   label: "Kommandobro",     icon: LayoutDashboard },
  { id: "sales",  label: "Salg & Kunder",   icon: ShoppingBag },
  { id: "cont",   label: "Innhold & SEO",   icon: FileText },
  { id: "mark",   label: "Markedsføring",   icon: Megaphone, badge: 3 },
  { id: "ana",    label: "Innsikt",         icon: BarChart3 },
  { id: "matrix", label: "MatrixCore",      icon: Cpu, section: true },
];

const MATRIX_SUB: { id: string; label: string; badge?: number; active?: boolean }[] = [
  { id: "overview", label: "Oversikt" },
  { id: "drift",    label: "Driftskø", badge: 7, active: true },
  { id: "model",    label: "Modeller & nøkler" },
  { id: "audit",    label: "Audit-logg" },
  { id: "policy",   label: "Policyer & tilgang" },
];

function StatusChip({ status }: { status: JobStatus }) {
  const c = STATUS_COLOR[status];
  return (
    <span className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 ${c.bg} ${c.text} text-[10px] font-medium uppercase tracking-wider`}>
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot} ${status === "running" ? "animate-pulse" : ""}`} />
      {STATUS_LABEL[status]}
    </span>
  );
}

function QualityBar({ q }: { q: number }) {
  const color = q >= 85 ? "bg-green-500" : q >= 70 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-2 w-20">
      <div className="flex-1 h-1 bg-stone-200">
        <div className={`h-full ${color}`} style={{ width: `${q}%` }} />
      </div>
      <span className="text-[10px] tabular-nums text-stone-700 font-medium">{q}</span>
    </div>
  );
}

function RowActions({ status, kind }: { status: JobStatus; kind: "video" | "schedule" | "sync" }) {
  return (
    <div className="flex items-center justify-end gap-0.5">
      {status === "failed" && (
        <button className="text-[10px] px-1.5 py-1 hover:bg-stone-100 text-stone-700 inline-flex items-center gap-1" title="Prøv på nytt">
          <RotateCcw className="w-3 h-3" /> Retry
        </button>
      )}
      {status === "running" && kind !== "sync" && (
        <button className="text-[10px] px-1.5 py-1 hover:bg-stone-100 text-stone-700 inline-flex items-center gap-1" title="Avbryt">
          <X className="w-3 h-3" /> Avbryt
        </button>
      )}
      {status === "queued" && kind === "sync" && (
        <button className="text-[10px] px-1.5 py-1 text-stone-700 hover:bg-stone-100 inline-flex items-center gap-1" title="Kjør sjekk nå">
          <Play className="w-3 h-3" /> Kjør nå
        </button>
      )}
      {kind === "sync" && status !== "queued" && (
        <button className="text-[10px] px-1.5 py-1 text-stone-700 hover:bg-stone-100 inline-flex items-center gap-1" title="Kjør sjekk nå">
          <RefreshCw className="w-3 h-3" /> Kjør sjekk
        </button>
      )}
      <button className="text-[10px] px-1.5 py-1 hover:bg-stone-100 text-stone-500 inline-flex items-center gap-1">
        Detaljer <ChevronRight className="w-3 h-3" />
      </button>
    </div>
  );
}

type Column = { key: string; label: string; w?: string; align?: "left" | "right" | "center" };

function DriftsKoTabell({
  rows, columns, statusFilter, kind, render, emptyHint,
}: {
  rows: BaseJob[] | SyncSource[];
  columns: Column[];
  statusFilter: JobStatus | "all";
  kind: "video" | "schedule" | "sync";
  render: (row: BaseJob | SyncSource) => React.ReactNode[];
  emptyHint: string;
}) {
  const filtered = rows.filter(r => statusFilter === "all" || r.status === statusFilter);
  return (
    <div className="bg-white border border-stone-200">
      <table className="w-full text-[11px] tabular-nums">
        <thead className="bg-stone-50 border-b border-stone-200">
          <tr className="text-[9px] uppercase tracking-wider text-stone-500">
            {columns.map(c => (
              <th key={c.key} className={`px-3 py-2 font-medium ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"} ${c.w ?? ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-8 text-center text-[11px] text-stone-500">
                {emptyHint}
              </td>
            </tr>
          )}
          {filtered.map((row, i) => (
            <tr key={row.id} className="border-b border-stone-100 hover:bg-stone-50 group" data-testid={`row-driftko-${kind}-${row.id}`}>
              {render(row).map((cell, j) => (
                <td key={j} className={`px-3 py-2 align-top ${columns[j].align === "right" ? "text-right" : columns[j].align === "center" ? "text-center" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-3 py-2 border-t border-stone-100 bg-stone-50/50 flex items-center justify-between text-[10px] text-stone-500">
        <span>{filtered.length} av {rows.length} jobber</span>
        <span className="font-mono">/api/admin/{kind === "video" ? "video-render-jobs" : kind === "schedule" ? "schedule-runs" : "source-health-checks"}</span>
      </div>
    </div>
  );
}

function VideoJobRow(row: BaseJob): React.ReactNode[] {
  return [
    <div className="flex flex-col">
      <span className="text-[11px] text-stone-900 font-medium leading-tight">{row.type}</span>
      {row.detail && <span className="text-[10px] text-stone-500 leading-tight mt-0.5">{row.detail}</span>}
      <span className="text-[10px] text-stone-400 font-mono leading-tight mt-0.5">{row.id}</span>
    </div>,
    <StatusChip status={row.status} />,
    <span className="text-[11px] text-stone-700">{row.created}</span>,
    <span className="text-[11px] text-stone-900 font-medium">{row.duration}</span>,
    <span className="text-[11px] text-stone-700">{row.cost ?? "—"}</span>,
    <RowActions status={row.status} kind="video" />,
  ];
}

const SCHEDULE_KIND_LABEL: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  blueprint: { label: "Artikkel",  icon: FileText,  color: "text-violet-700 bg-violet-100" },
  rapport:   { label: "Rapport",   icon: BarChart3, color: "text-blue-700 bg-blue-100" },
  sms:       { label: "SMS-flow",  icon: Mail,      color: "text-pink-700 bg-pink-100" },
};

function ScheduleRunRow(row: BaseJob): React.ReactNode[] {
  const k = SCHEDULE_KIND_LABEL[row.source ?? "blueprint"];
  const Icon = k.icon;
  return [
    <div className="flex items-start gap-2">
      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 ${k.color} text-[9px] font-medium uppercase tracking-wider mt-0.5`}>
        <Icon className="w-2.5 h-2.5" /> {k.label}
      </span>
      <div className="flex flex-col min-w-0">
        <span className="text-[11px] text-stone-900 font-medium leading-tight truncate">{row.type}</span>
        {row.detail && <span className="text-[10px] text-stone-500 leading-tight mt-0.5">{row.detail}</span>}
        <span className="text-[10px] text-stone-400 font-mono leading-tight mt-0.5">{row.id}</span>
      </div>
    </div>,
    <StatusChip status={row.status} />,
    <span className="text-[11px] text-stone-700">{row.created}</span>,
    <span className="text-[11px] text-stone-900 font-medium">{row.duration}</span>,
    <span className="text-[11px] text-stone-700">{row.cost ?? "—"}</span>,
    row.quality !== undefined ? <QualityBar q={row.quality} /> : <span className="text-[10px] text-stone-400">—</span>,
    <RowActions status={row.status} kind="schedule" />,
  ];
}

function SyncRow(row: SyncSource): React.ReactNode[] {
  const Icon = row.icon;
  return [
    <div className="flex items-start gap-2">
      <div className="w-7 h-7 bg-stone-100 flex items-center justify-center flex-shrink-0">
        <Icon className="w-3.5 h-3.5 text-stone-700" strokeWidth={1.5} />
      </div>
      <div className="flex flex-col min-w-0">
        <span className="text-[11px] text-stone-900 font-medium leading-tight">{row.name}</span>
        <span className="text-[10px] text-stone-500 leading-tight">{row.kind}</span>
      </div>
    </div>,
    <StatusChip status={row.status} />,
    <span className="text-[11px] text-stone-700">{row.lastCheck}</span>,
    <div className="flex flex-col">
      <span className="text-[11px] text-stone-700">{row.items ?? "—"}</span>
      {row.detail && <span className={`text-[10px] leading-tight mt-0.5 ${row.status === "failed" ? "text-red-700" : "text-stone-500"}`}>{row.detail}</span>}
    </div>,
    <RowActions status={row.status} kind="sync" />,
  ];
}

const VIDEO_COLUMNS: Column[] = [
  { key: "type",     label: "Jobb" },
  { key: "status",   label: "Status",     w: "w-[110px]" },
  { key: "created",  label: "Opprettet",  w: "w-[140px]" },
  { key: "duration", label: "Varighet",   w: "w-[100px]" },
  { key: "cost",     label: "Kostnad",    w: "w-[90px]" },
  { key: "act",      label: "",           w: "w-[210px]", align: "right" },
];

const SCHEDULE_COLUMNS: Column[] = [
  { key: "type",     label: "Kjøring" },
  { key: "status",   label: "Status",     w: "w-[110px]" },
  { key: "created",  label: "Opprettet",  w: "w-[140px]" },
  { key: "duration", label: "Varighet",   w: "w-[100px]" },
  { key: "cost",     label: "Kostnad",    w: "w-[90px]" },
  { key: "quality",  label: "Kvalitet",   w: "w-[110px]" },
  { key: "act",      label: "",           w: "w-[200px]", align: "right" },
];

const SYNC_COLUMNS: Column[] = [
  { key: "src",      label: "Kilde" },
  { key: "status",   label: "Status",      w: "w-[110px]" },
  { key: "last",     label: "Siste sjekk", w: "w-[140px]" },
  { key: "items",    label: "Resultat" },
  { key: "act",      label: "",            w: "w-[230px]", align: "right" },
];

function activeCount(rows: { status: JobStatus }[]) {
  return rows.filter(r => r.status === "running" || r.status === "queued").length;
}

function failedCount(rows: { status: JobStatus }[]) {
  return rows.filter(r => r.status === "failed").length;
}

type TabId = "video" | "schedule" | "sync";

export function Driftsko() {
  const [tab, setTab] = useState<TabId>("video");
  const [statusFilter, setStatusFilter] = useState<JobStatus | "all">("all");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [tick, setTick] = useState(0);

  const counts = useMemo(() => ({
    video:    { active: activeCount(VIDEO_JOBS),     failed: failedCount(VIDEO_JOBS),     total: VIDEO_JOBS.length },
    schedule: { active: activeCount(SCHEDULE_RUNS),  failed: failedCount(SCHEDULE_RUNS),  total: SCHEDULE_RUNS.length },
    sync:     { active: activeCount(SYNC_SOURCES),   failed: failedCount(SYNC_SOURCES),   total: SYNC_SOURCES.length },
  }), []);

  const totalActive = counts.video.active + counts.schedule.active + counts.sync.active;
  const totalFailed = counts.video.failed + counts.schedule.failed + counts.sync.failed;
  const hasActive   = totalActive > 0;

  // Auto-refresh ticker — only runs while there are active jobs
  useEffect(() => {
    if (!autoRefresh || !hasActive) return;
    const id = window.setInterval(() => setTick(t => t + 1), 4000);
    return () => window.clearInterval(id);
  }, [autoRefresh, hasActive]);

  const lastRefreshLabel = tick === 0 ? "for noen sekunder siden" : `for ${(tick * 4) % 60} s siden`;

  // Reset filter when switching tabs so the user always sees something
  function switchTab(next: TabId) {
    setTab(next);
    setStatusFilter("all");
  }

  return (
    <div className="min-h-screen flex bg-stone-100" style={{ fontFamily: "Inter, system-ui, sans-serif" }} data-testid="page-matrixcore-driftsko">
      {/* SIDEBAR */}
      <aside className="w-60 bg-stone-900 text-stone-300 flex flex-col">
        <div className="px-5 py-4 border-b border-stone-800 flex items-center gap-2">
          <div className="w-8 h-8 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
            <span className="text-stone-900 text-xs font-bold">RT</span>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-stone-100 leading-tight">Royal Tan</div>
            <div className="text-[9px] uppercase tracking-wider" style={{ color: GOLD }}>MatrixCore · Drift</div>
          </div>
        </div>

        <nav className="p-2 flex-1 overflow-y-auto">
          {NAV.map(n => {
            const Icon = n.icon;
            if (n.id === "matrix") {
              return (
                <div key={n.id} className="mt-3">
                  <div className="flex items-center gap-3 px-3 py-2 text-[12px] text-stone-200 bg-stone-800/60">
                    <Icon className="w-4 h-4" strokeWidth={1.5} />
                    <span className="flex-1 font-medium">{n.label}</span>
                    <ChevronDown className="w-3 h-3 text-stone-500" />
                  </div>
                  <div className="ml-3 mt-0.5 border-l border-stone-800 pl-2">
                    {MATRIX_SUB.map(s => (
                      <a
                        key={s.id}
                        href="#"
                        className={`flex items-center gap-2 px-3 py-1.5 text-[11px] mb-0.5 ${s.active ? "bg-stone-800 text-white" : "text-stone-400 hover:bg-stone-800/40 hover:text-stone-200"}`}
                        data-testid={`link-matrix-sub-${s.id}`}
                      >
                        <span className="flex-1">{s.label}</span>
                        {s.badge !== undefined && s.badge > 0 && (
                          <span
                            className="text-[9px] px-1.5 py-0.5 font-bold tabular-nums"
                            style={s.active
                              ? { backgroundColor: GOLD, color: "#1c1917" }
                              : { backgroundColor: "#dc2626", color: "white" }}
                            data-testid={`badge-sidebar-driftko-${s.id}`}
                          >
                            {s.badge}
                          </span>
                        )}
                      </a>
                    ))}
                  </div>
                </div>
              );
            }
            return (
              <a
                key={n.id}
                href="#"
                className={`flex items-center gap-3 px-3 py-2 text-[12px] mb-0.5 ${n.active ? "bg-stone-800 text-white" : "text-stone-400 hover:bg-stone-800/50 hover:text-stone-200"}`}
              >
                <Icon className="w-4 h-4" strokeWidth={1.5} />
                <span className="flex-1">{n.label}</span>
                {n.badge && (
                  <span className="text-[9px] px-1.5 py-0.5 bg-amber-500 text-stone-900 font-bold">{n.badge}</span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="p-3 border-t border-stone-800 bg-stone-950">
          <div className="text-[9px] uppercase tracking-wider text-stone-500 mb-2 font-medium flex items-center gap-1.5">
            <Activity className="w-3 h-3" /> Drifts-puls
          </div>
          <div className="space-y-1.5 text-[10px]">
            <div className="flex items-center justify-between">
              <span className="text-stone-400">Aktive jobber</span>
              <span className="text-stone-100 font-semibold tabular-nums">{totalActive}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-stone-400">Feilet i dag</span>
              <span className={`tabular-nums font-semibold ${totalFailed > 0 ? "text-red-400" : "text-stone-300"}`}>{totalFailed}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-stone-400">Render-noder</span>
              <span className="flex items-center gap-1 text-green-400"><span className="w-1.5 h-1.5 bg-green-400 rounded-full" />4 / 4</span>
            </div>
          </div>
        </div>

        <div className="p-3 border-t border-stone-800 flex items-center gap-2">
          <div className="w-7 h-7 bg-stone-700 text-white text-[10px] font-bold flex items-center justify-center">AS</div>
          <div className="flex-1 min-w-0">
            <div className="text-[11px] text-stone-200 font-medium truncate">André Solberg</div>
            <div className="text-[9px] text-stone-500">Driftsansvarlig</div>
          </div>
          <Bell className="w-3.5 h-3.5 text-stone-500" />
        </div>
      </aside>

      {/* MAIN */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* TOP BAR */}
        <header className="bg-white border-b border-stone-200">
          <div className="px-6 pt-4 pb-3">
            <div className="flex items-center gap-1.5 text-[10px] text-stone-500 mb-1">
              <span>MatrixCore</span>
              <ChevronRight className="w-3 h-3" />
              <span className="text-stone-900 font-medium">Driftskø</span>
              <span className="text-stone-300 mx-1">·</span>
              <span className="font-mono">/admin/matrixcore/driftsko</span>
            </div>
            <div className="flex items-end justify-between gap-4">
              <div>
                <h1 className="text-xl font-semibold text-stone-900 tracking-tight">Driftskø</h1>
                <p className="text-[12px] text-stone-500 mt-0.5">
                  Alle bakgrunns-jobber på ett sted — video-render, innholds-kjøringer og integrasjons-synk.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-stone-50 border border-stone-200">
                  <span className={`w-1.5 h-1.5 rounded-full ${hasActive ? "bg-green-500 animate-pulse" : "bg-stone-400"}`} />
                  <span className="text-[10px] text-stone-700">
                    Auto-refresh {autoRefresh && hasActive ? "på" : autoRefresh ? "venter" : "av"}
                  </span>
                  <span className="text-[10px] text-stone-400">· sist {lastRefreshLabel}</span>
                  <button
                    className="ml-1 text-[10px] text-stone-500 hover:text-stone-900 underline-offset-2 hover:underline"
                    onClick={() => setAutoRefresh(v => !v)}
                    data-testid="button-toggle-autorefresh"
                  >
                    {autoRefresh ? "skru av" : "skru på"}
                  </button>
                </div>
                <button className="px-2.5 py-1.5 border border-stone-200 hover:bg-stone-50 inline-flex items-center gap-1.5 text-[11px] text-stone-700" data-testid="button-refresh-now">
                  <RefreshCw className="w-3 h-3" /> Oppdater nå
                </button>
                <button className="px-2.5 py-1.5 border border-stone-200 hover:bg-stone-50 inline-flex items-center gap-1.5 text-[11px] text-stone-700">
                  <ExternalLink className="w-3 h-3" /> Åpne audit-logg
                </button>
              </div>
            </div>
          </div>

          {/* SUMMARY STRIP */}
          <div className="px-6 pb-3 grid grid-cols-4 gap-3">
            <div className="bg-stone-900 text-stone-100 px-3 py-2.5 flex items-center justify-between">
              <div>
                <div className="text-[9px] uppercase tracking-wider" style={{ color: GOLD }}>Aktive nå</div>
                <div className="text-lg font-semibold tabular-nums">{totalActive}</div>
              </div>
              <Sparkles className="w-4 h-4" style={{ color: GOLD }} />
            </div>
            <div className="bg-white border border-stone-200 px-3 py-2.5 flex items-center justify-between">
              <div>
                <div className="text-[9px] uppercase tracking-wider text-stone-500">Video-render</div>
                <div className="text-lg font-semibold tabular-nums text-stone-900">{counts.video.active}<span className="text-[10px] text-stone-400 ml-1 font-normal">/ {counts.video.total}</span></div>
              </div>
              <Film className="w-4 h-4 text-stone-500" strokeWidth={1.5} />
            </div>
            <div className="bg-white border border-stone-200 px-3 py-2.5 flex items-center justify-between">
              <div>
                <div className="text-[9px] uppercase tracking-wider text-stone-500">Innhold & rapporter</div>
                <div className="text-lg font-semibold tabular-nums text-stone-900">{counts.schedule.active}<span className="text-[10px] text-stone-400 ml-1 font-normal">/ {counts.schedule.total}</span></div>
              </div>
              <ListChecks className="w-4 h-4 text-stone-500" strokeWidth={1.5} />
            </div>
            <div className="bg-white border border-stone-200 px-3 py-2.5 flex items-center justify-between">
              <div>
                <div className="text-[9px] uppercase tracking-wider text-stone-500">Synk & integrasjoner</div>
                <div className="text-lg font-semibold tabular-nums text-stone-900">{counts.sync.active}<span className="text-[10px] text-stone-400 ml-1 font-normal">/ {counts.sync.total}</span></div>
              </div>
              <Plug className="w-4 h-4 text-stone-500" strokeWidth={1.5} />
            </div>
          </div>

          {/* TABS */}
          <div className="px-6 flex items-end justify-between border-t border-stone-100">
            <div className="flex">
              {[
                { id: "video"    as TabId, label: "Video",                 icon: Film,       count: counts.video },
                { id: "schedule" as TabId, label: "Innhold & rapporter",   icon: ListChecks, count: counts.schedule },
                { id: "sync"     as TabId, label: "Synk & integrasjoner", icon: Plug,       count: counts.sync },
              ].map(t => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => switchTab(t.id)}
                    className={`px-4 py-2.5 text-[12px] inline-flex items-center gap-2 border-b-2 -mb-px ${active ? "border-stone-900 text-stone-900 font-semibold" : "border-transparent text-stone-500 hover:text-stone-900"}`}
                    data-testid={`tab-driftko-${t.id}`}
                  >
                    <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{t.label}</span>
                    {t.count.active > 0 && (
                      <span className="ml-1 text-[9px] px-1.5 py-0.5 bg-blue-100 text-blue-800 font-bold tabular-nums">{t.count.active}</span>
                    )}
                    {t.count.failed > 0 && (
                      <span className="text-[9px] px-1.5 py-0.5 bg-red-100 text-red-800 font-bold tabular-nums" title={`${t.count.failed} feilet`}>{t.count.failed}</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 pb-1.5">
              <span className="text-[10px] text-stone-400">Gjenbruker</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 bg-stone-100 text-stone-700">DriftsKoTabell</span>
            </div>
          </div>
        </header>

        {/* CONTENT */}
        <div className="flex-1 overflow-auto p-6 pt-4 space-y-3" style={{ minHeight: 0 }}>
          {/* FILTERS */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <Filter className="w-3 h-3 text-stone-500 mr-1" />
              {STATUS_FILTERS.map(f => {
                const active = statusFilter === f.id;
                return (
                  <button
                    key={f.id}
                    onClick={() => setStatusFilter(f.id)}
                    className={`text-[11px] px-2.5 py-1 border ${active ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-700 border-stone-200 hover:bg-stone-50"}`}
                    data-testid={`filter-status-${f.id}`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 bg-white border border-stone-200 px-2 py-1 w-56">
                <Search className="w-3 h-3 text-stone-500" />
                <input className="bg-transparent text-[11px] outline-none flex-1" placeholder={tab === "sync" ? "Søk etter kilde…" : "Søk etter jobb-id eller tittel…"} />
              </div>
              {tab === "schedule" && (
                <button className="text-[11px] px-2.5 py-1.5 border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1.5">
                  <MoreHorizontal className="w-3 h-3" /> Type
                </button>
              )}
            </div>
          </div>

          {/* CONTEXTUAL ALERT */}
          {tab === "sync" && counts.sync.failed > 0 && (
            <div className="border border-red-200 bg-red-50 px-3 py-2 flex items-center gap-2 text-[11px] text-red-800">
              <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
              <span><strong>Stripe-synk feilet</strong> — API-nøkkel utløpt. Be André eller Hanna fornye den i Innstillinger → Integrasjoner.</span>
              <button className="ml-auto text-[11px] px-2 py-0.5 border border-red-300 text-red-800 hover:bg-red-100">Åpne integrasjon</button>
            </div>
          )}
          {tab === "schedule" && counts.schedule.failed > 0 && (
            <div className="border border-red-200 bg-red-50 px-3 py-2 flex items-center gap-2 text-[11px] text-red-800">
              <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
              <span><strong>SMS-flow Velkomst-serie 2 feilet</strong> — Twilio avviste avsender-id. Sjekk Twilio-integrasjonen og prøv på nytt.</span>
              <button className="ml-auto text-[11px] px-2 py-0.5 border border-red-300 text-red-800 hover:bg-red-100">Retry</button>
            </div>
          )}
          {tab === "video" && counts.video.failed > 0 && (
            <div className="border border-amber-200 bg-amber-50 px-3 py-2 flex items-center gap-2 text-[11px] text-amber-900">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span><strong>1 render-jobb timet ut</strong> på render-node 2. Hvis det skjer igjen, vurder å øke timeout fra 30 til 60 sekunder.</span>
            </div>
          )}

          {/* TABLES */}
          {tab === "video" && (
            <DriftsKoTabell
              kind="video"
              rows={VIDEO_JOBS}
              columns={VIDEO_COLUMNS}
              statusFilter={statusFilter}
              render={(r) => VideoJobRow(r as BaseJob)}
              emptyHint="Ingen render-jobber matcher filteret. Justér status-filteret over."
            />
          )}
          {tab === "schedule" && (
            <DriftsKoTabell
              kind="schedule"
              rows={SCHEDULE_RUNS}
              columns={SCHEDULE_COLUMNS}
              statusFilter={statusFilter}
              render={(r) => ScheduleRunRow(r as BaseJob)}
              emptyHint="Ingen kjøringer matcher filteret. Justér status-filteret over."
            />
          )}
          {tab === "sync" && (
            <DriftsKoTabell
              kind="sync"
              rows={SYNC_SOURCES}
              columns={SYNC_COLUMNS}
              statusFilter={statusFilter}
              render={(r) => SyncRow(r as SyncSource)}
              emptyHint="Ingen kilder matcher filteret."
            />
          )}

          {/* FOOTER NOTE */}
          <div className="flex items-center justify-between text-[10px] text-stone-500 pt-1">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5"><Zap className="w-3 h-3" /> Auto-refresh kjører kun mens det finnes aktive jobber</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-3 h-3 text-green-600" /> Henter ekte data fra <span className="font-mono">video_render_jobs</span>, <span className="font-mono">schedule_runs</span> og <span className="font-mono">source_health_checks</span></span>
            </div>
            <span className="font-mono">v 1.0 · MatrixCore Drift</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Driftsko;
