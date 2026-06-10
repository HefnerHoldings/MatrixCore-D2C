import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard, ShoppingBag, FileText, Megaphone, BarChart3,
  Cpu, Film, Plug, Activity, RefreshCw, AlertTriangle, CheckCircle2, Clock,
  Play, RotateCcw, X, ChevronRight, ChevronDown, Filter, Search,
  ExternalLink, Bell, Sparkles, Database, Mail,
  ListChecks, Zap, Globe, MoreHorizontal,
  BellOff, BellRing, Settings2, ShieldAlert, AtSign, Inbox,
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
  progress?: number;     // 0-100, only meaningful for running rows
  etaLabel?: string;     // e.g. "~30 s igjen", from backend ETA estimate
  phaseLabel?: string;   // e.g. "Fase 3 av 5"
};

const VIDEO_JOBS: BaseJob[] = [
  { id: "vrj_82914", type: "Hero · Adriana 32 Premium", status: "running",   created: "for 2 min siden",  createdMs: 2*60_000,   duration: "1 m 42 s", cost: "12,40 kr",  detail: "1080p · 18 s · template Lux-Cinema",        progress: 62, etaLabel: "~1 m igjen",     phaseLabel: "Render-fase 3 av 5 · Komposisjon" },
  { id: "vrj_82912", type: "Story · Sahara Pro 48",      status: "running",   created: "for 4 min siden",  createdMs: 4*60_000,   duration: "3 m 11 s", cost: "21,80 kr",  detail: "9:16 · 22 s · template Premium-Editorial", progress: 78, etaLabel: "~30 s igjen",    phaseLabel: "Render-fase 4 av 5 · Lyd-mix" },
  { id: "vrj_82910", type: "Reel · Påske-retargeting",   status: "queued",    created: "for 6 min siden",  createdMs: 6*60_000,   duration: "—",        cost: "—",         detail: "Venter på render-node 4" },
  { id: "vrj_82908", type: "Reel · Black Week-teaser",   status: "queued",    created: "for 7 min siden",  createdMs: 7*60_000,   duration: "—",        cost: "—",         detail: "Køposisjon 2 av 3" },
  { id: "vrj_82905", type: "Hero · Cleopatra Vertical",  status: "succeeded", created: "for 12 min siden", createdMs: 12*60_000,  duration: "2 m 04 s", cost: "14,90 kr",  detail: "Push til WP og Meta-bibliotek" },
  { id: "vrj_82902", type: "Story · Riviera Standard",   status: "failed",    created: "for 18 min siden", createdMs: 18*60_000,  duration: "0 m 38 s", cost: "3,10 kr",   detail: "Render-node timeout etter 30 s · prøv på nytt" },
  { id: "vrj_82899", type: "Hero · Kampanje-mal",        status: "succeeded", created: "for 24 min siden", createdMs: 24*60_000,  duration: "1 m 51 s", cost: "11,20 kr" },
  { id: "vrj_82895", type: "Reel · Sommer-2026 Var A",   status: "cancelled", created: "for 41 min siden", createdMs: 41*60_000,  duration: "—",        cost: "—",         detail: "Avbrutt av André" },
];

const SCHEDULE_RUNS: BaseJob[] = [
  { id: "srn_47102", type: "Artikkel-blueprint · Solskinns-pleie 2026", status: "running",   created: "for 3 min siden",  createdMs: 3*60_000,  duration: "0 m 48 s", cost: "1,80 kr",   quality: 91, detail: "Bilder genereres", source: "blueprint", progress: 60, etaLabel: "~35 s igjen", phaseLabel: "Fase 3 av 5 · Bilder" },
  { id: "srn_47099", type: "Ukerapport · Salg + Marked",                 status: "running",   created: "for 5 min siden",  createdMs: 5*60_000,  duration: "1 m 12 s", cost: "2,40 kr",                detail: "Henter data fra WooCommerce", source: "rapport", progress: 45, etaLabel: "~1 m 30 s igjen", phaseLabel: "Steg 2 av 4 · WooCommerce-uttrekk" },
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
  progress?: number;     // 0-100, only meaningful for running rows
  etaLabel?: string;     // e.g. "~50 s igjen"
  itemsDone?: number;    // when API gives x of y
  itemsTotal?: number;
  itemsUnit?: string;    // e.g. "produkter"
};

const SYNC_SOURCES: SyncSource[] = [
  { id: "src_woo",     name: "WooCommerce · royaltan.no",      kind: "Produkter & ordrer", status: "running",   lastCheck: "kjører nå",      lastCheckMs: 0,            items: "264 av 412 produkter · 87 ordrer", detail: "Inkrementell synk · ~50 s igjen", progress: 64, etaLabel: "~50 s igjen", itemsDone: 264, itemsTotal: 412, itemsUnit: "produkter", icon: ShoppingBag },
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

function ProgressStrip({ value, label, testId }: { value: number; label?: string; testId?: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="mt-1.5" data-testid={testId}>
      <div className="h-0.5 bg-stone-200 overflow-hidden">
        <div
          className="h-full bg-blue-500 transition-all duration-500"
          style={{ width: `${clamped}%` }}
        />
      </div>
      {label && (
        <div className="flex items-center justify-between mt-0.5 text-[9px] text-stone-500 leading-tight">
          <span className="truncate">{label}</span>
          <span className="tabular-nums font-medium text-stone-600 ml-2">{clamped} %</span>
        </div>
      )}
    </div>
  );
}

function DurationWithEta({ duration, etaLabel }: { duration: string; etaLabel?: string }) {
  if (!etaLabel) {
    return <span className="text-[11px] text-stone-900 font-medium">{duration}</span>;
  }
  return (
    <div className="flex flex-col leading-tight">
      <span className="text-[11px] text-stone-900 font-medium">{duration}</span>
      <span className="text-[10px] text-blue-700 tabular-nums">· {etaLabel}</span>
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
  rows, columns, statusFilter, kind, render, emptyHint, highlightId, registerRowRef,
}: {
  rows: BaseJob[] | SyncSource[];
  columns: Column[];
  statusFilter: JobStatus | "all";
  kind: "video" | "schedule" | "sync";
  render: (row: BaseJob | SyncSource) => React.ReactNode[];
  emptyHint: string;
  highlightId?: string | null;
  registerRowRef?: (id: string, el: HTMLTableRowElement | null) => void;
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
          {filtered.map((row) => {
            const isHL = highlightId === row.id;
            return (
              <tr
                key={row.id}
                ref={(el) => registerRowRef?.(row.id, el)}
                className={`border-b border-stone-100 group ${isHL ? "bg-amber-50 ring-2 ring-amber-400 ring-inset" : "hover:bg-stone-50"}`}
                data-testid={`row-driftko-${kind}-${row.id}`}
              >
                {render(row).map((cell, j) => (
                  <td key={j} className={`px-3 py-2 align-top ${columns[j].align === "right" ? "text-right" : columns[j].align === "center" ? "text-center" : ""}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            );
          })}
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
  const isRunning = row.status === "running";
  return [
    <div className="flex flex-col">
      <span className="text-[11px] text-stone-900 font-medium leading-tight">{row.type}</span>
      {row.detail && <span className="text-[10px] text-stone-500 leading-tight mt-0.5">{row.detail}</span>}
      <span className="text-[10px] text-stone-400 font-mono leading-tight mt-0.5">{row.id}</span>
      {isRunning && row.progress !== undefined && (
        <ProgressStrip
          value={row.progress}
          label={row.phaseLabel}
          testId={`progress-driftko-video-${row.id}`}
        />
      )}
    </div>,
    <StatusChip status={row.status} />,
    <span className="text-[11px] text-stone-700">{row.created}</span>,
    <DurationWithEta duration={row.duration} etaLabel={isRunning ? row.etaLabel : undefined} />,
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
  const isRunning = row.status === "running";
  return [
    <div className="flex items-start gap-2">
      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 ${k.color} text-[9px] font-medium uppercase tracking-wider mt-0.5`}>
        <Icon className="w-2.5 h-2.5" /> {k.label}
      </span>
      <div className="flex flex-col min-w-0 flex-1">
        <span className="text-[11px] text-stone-900 font-medium leading-tight truncate">{row.type}</span>
        {row.detail && <span className="text-[10px] text-stone-500 leading-tight mt-0.5">{row.detail}</span>}
        <span className="text-[10px] text-stone-400 font-mono leading-tight mt-0.5">{row.id}</span>
        {isRunning && row.progress !== undefined && (
          <ProgressStrip
            value={row.progress}
            label={row.phaseLabel}
            testId={`progress-driftko-schedule-${row.id}`}
          />
        )}
      </div>
    </div>,
    <StatusChip status={row.status} />,
    <span className="text-[11px] text-stone-700">{row.created}</span>,
    <DurationWithEta duration={row.duration} etaLabel={isRunning ? row.etaLabel : undefined} />,
    <span className="text-[11px] text-stone-700">{row.cost ?? "—"}</span>,
    row.quality !== undefined ? <QualityBar q={row.quality} /> : <span className="text-[10px] text-stone-400">—</span>,
    <RowActions status={row.status} kind="schedule" />,
  ];
}

function SyncRow(row: SyncSource): React.ReactNode[] {
  const Icon = row.icon;
  const isRunning = row.status === "running";
  const itemsLabel =
    isRunning && row.itemsDone !== undefined && row.itemsTotal !== undefined
      ? `${row.itemsDone.toLocaleString("nb-NO")} av ${row.itemsTotal.toLocaleString("nb-NO")}${row.itemsUnit ? ` ${row.itemsUnit}` : ""}`
      : row.items ?? "—";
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
    <div className="flex flex-col leading-tight">
      <span className="text-[11px] text-stone-700">{row.lastCheck}</span>
      {isRunning && row.etaLabel && (
        <span className="text-[10px] text-blue-700 tabular-nums">· {row.etaLabel}</span>
      )}
    </div>,
    <div className="flex flex-col">
      <span className="text-[11px] text-stone-700">{itemsLabel}</span>
      {row.detail && <span className={`text-[10px] leading-tight mt-0.5 ${row.status === "failed" ? "text-red-700" : "text-stone-500"}`}>{row.detail}</span>}
      {isRunning && row.progress !== undefined && (
        <ProgressStrip
          value={row.progress}
          testId={`progress-driftko-sync-${row.id}`}
        />
      )}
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

// ---------- Notifications: per-source preferences + in-app/e-post varsler ----------

type PrefCategory = "video" | "schedule" | "sync";

type NotificationPref = {
  id: string;            // stable identifier, e.g. "video.hero", "sync.stripe"
  label: string;         // display label
  category: PrefCategory;
  isCritical: boolean;   // critical = e-post forhåndsanbefalt
  inApp: boolean;
  email: boolean;
};

const DEFAULT_PREFS: NotificationPref[] = [
  // Video render
  { id: "video.hero",   label: "Hero-render",                category: "video",    isCritical: true,  inApp: true,  email: true  },
  { id: "video.story",  label: "Story-render",               category: "video",    isCritical: false, inApp: true,  email: false },
  { id: "video.reel",   label: "Reel-render",                category: "video",    isCritical: false, inApp: true,  email: false },
  // Schedule
  { id: "schedule.blueprint", label: "Artikkel-blueprint",   category: "schedule", isCritical: false, inApp: true,  email: false },
  { id: "schedule.rapport",   label: "Rapport-kjøring",      category: "schedule", isCritical: false, inApp: true,  email: false },
  { id: "schedule.sms",       label: "SMS-flow",             category: "schedule", isCritical: true,  inApp: true,  email: true  },
  // Sync
  { id: "sync.stripe",   label: "Stripe-synk",               category: "sync",     isCritical: true,  inApp: true,  email: true  },
  { id: "sync.woo",      label: "WooCommerce-synk",          category: "sync",     isCritical: true,  inApp: true,  email: true  },
  { id: "sync.bring",    label: "Bring-synk",                category: "sync",     isCritical: false, inApp: true,  email: false },
  { id: "sync.klaviyo",  label: "Klaviyo-synk",              category: "sync",     isCritical: false, inApp: true,  email: false },
  { id: "sync.meta",     label: "Meta Business",             category: "sync",     isCritical: false, inApp: true,  email: false },
  { id: "sync.ga",       label: "Google Analytics 4",        category: "sync",     isCritical: false, inApp: false, email: false },
  { id: "sync.wp",       label: "WordPress-synk",            category: "sync",     isCritical: false, inApp: true,  email: false },
];

const PREF_CATEGORY_LABEL: Record<PrefCategory, string> = {
  video:    "Video-render",
  schedule: "Innhold & rapporter",
  sync:     "Synk & integrasjoner",
};

const PREF_CATEGORY_ICON: Record<PrefCategory, React.ElementType> = {
  video: Film, schedule: ListChecks, sync: Plug,
};

type JobNotification = {
  id: string;
  jobId: string;
  category: PrefCategory;
  prefId: string;       // refers to NotificationPref.id
  title: string;
  detail: string;
  time: string;
  timeMs: number;
  isCritical: boolean;
  emailSent: boolean;
  read: boolean;
};

// Initial notifications generated from the failed jobs already in the data
const INITIAL_NOTIFICATIONS: JobNotification[] = [
  {
    id: "ntf_001",
    jobId: "src_strpe",
    category: "sync",
    prefId: "sync.stripe",
    title: "Stripe-synk feilet",
    detail: "401 Unauthorized — fornyet API-nøkkel kreves",
    time: "for 1 t siden",
    timeMs: 60 * 60_000,
    isCritical: true,
    emailSent: true,
    read: false,
  },
  {
    id: "ntf_002",
    jobId: "srn_47081",
    category: "schedule",
    prefId: "schedule.sms",
    title: "SMS-flow Velkomst-serie 2 feilet",
    detail: "Twilio: ugyldig avsender — sjekk integrasjon",
    time: "for 36 min siden",
    timeMs: 36 * 60_000,
    isCritical: true,
    emailSent: true,
    read: false,
  },
  {
    id: "ntf_003",
    jobId: "vrj_82902",
    category: "video",
    prefId: "video.story",
    title: "Story · Riviera Standard feilet",
    detail: "Render-node timeout etter 30 s",
    time: "for 18 min siden",
    timeMs: 18 * 60_000,
    isCritical: false,
    emailSent: false,
    read: false,
  },
];

// Pool of failures the "Simuler ny feil"-knappen kan dytte inn for å vise demo-flyten
const SIMULATED_FAILURES: Omit<JobNotification, "id" | "time" | "timeMs" | "read">[] = [
  {
    jobId: "vrj_82914",
    category: "video",
    prefId: "video.hero",
    title: "Hero · Adriana 32 Premium feilet",
    detail: "Render-node 1 mistet kontakt — kampanje lanseres i dag, vurder retry nå",
    isCritical: true,
    emailSent: true,
  },
  {
    jobId: "vrj_82910",
    category: "video",
    prefId: "video.reel",
    title: "Reel · Påske-retargeting feilet",
    detail: "Mangler kildeklipp i Brand Gallery v2",
    isCritical: false,
    emailSent: false,
  },
  {
    jobId: "srn_47094",
    category: "schedule",
    prefId: "schedule.sms",
    title: "SMS-flow · Vinn-tilbake churn feilet",
    detail: "Twilio API svarte 503 — prøvd 3 ganger",
    isCritical: true,
    emailSent: true,
  },
  {
    jobId: "src_woo",
    category: "sync",
    prefId: "sync.woo",
    title: "WooCommerce-synk feilet",
    detail: "Connection refused mot royaltan.no — prøv på nytt om 5 min",
    isCritical: true,
    emailSent: true,
  },
];

// ---------- Notifications UI ----------

function NotificationItem({
  n, onOpen, prefs,
}: {
  n: JobNotification;
  onOpen: (n: JobNotification) => void;
  prefs: NotificationPref[];
}) {
  const pref = prefs.find(p => p.id === n.prefId);
  const Icon = PREF_CATEGORY_ICON[n.category];
  return (
    <button
      onClick={() => onOpen(n)}
      className={`w-full text-left px-3 py-2.5 border-b border-stone-100 hover:bg-stone-50 ${n.read ? "" : "bg-amber-50/50"}`}
      data-testid={`notification-item-${n.id}`}
    >
      <div className="flex items-start gap-2">
        <div className={`w-7 h-7 flex items-center justify-center flex-shrink-0 ${n.isCritical ? "bg-red-100 text-red-700" : "bg-stone-100 text-stone-700"}`}>
          {n.isCritical ? <ShieldAlert className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-stone-900 font-medium leading-tight">{n.title}</span>
            {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
          </div>
          <div className="text-[10px] text-stone-600 mt-0.5 leading-snug">{n.detail}</div>
          <div className="flex items-center gap-2 mt-1 text-[9px] text-stone-500 uppercase tracking-wider">
            <span className="inline-flex items-center gap-1">
              <Icon className="w-2.5 h-2.5" strokeWidth={1.8} />
              {pref?.label ?? n.prefId}
            </span>
            <span>·</span>
            <span>{n.time}</span>
            {n.emailSent && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-stone-700"><AtSign className="w-2.5 h-2.5" /> e-post sendt</span>
              </>
            )}
          </div>
        </div>
        <ChevronRight className="w-3 h-3 text-stone-400 flex-shrink-0 mt-1" />
      </div>
    </button>
  );
}

function PrefsRow({
  pref, onChange,
}: {
  pref: NotificationPref;
  onChange: (next: Partial<NotificationPref>) => void;
}) {
  return (
    <div className="grid grid-cols-[1fr_70px_70px] gap-3 items-center px-3 py-2 border-b border-stone-100 hover:bg-stone-50/50">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-[11px] text-stone-900 font-medium truncate">{pref.label}</span>
        {pref.isCritical && (
          <span className="inline-flex items-center gap-1 text-[8px] uppercase tracking-wider px-1 py-0.5 bg-red-100 text-red-700 font-semibold">
            <ShieldAlert className="w-2.5 h-2.5" /> Kritisk
          </span>
        )}
      </div>
      <label className="flex items-center justify-center gap-1.5 cursor-pointer" data-testid={`toggle-prefs-inapp-${pref.id}`}>
        <input
          type="checkbox"
          className="accent-stone-900"
          checked={pref.inApp}
          onChange={(e) => onChange({ inApp: e.target.checked })}
        />
        <span className="text-[10px] text-stone-600">In-app</span>
      </label>
      <label className="flex items-center justify-center gap-1.5 cursor-pointer" data-testid={`toggle-prefs-email-${pref.id}`}>
        <input
          type="checkbox"
          className="accent-stone-900"
          checked={pref.email}
          onChange={(e) => onChange({ email: e.target.checked })}
        />
        <span className="text-[10px] text-stone-600">E-post</span>
      </label>
    </div>
  );
}

export function Driftsko() {
  const [tab, setTab] = useState<TabId>("video");
  const [statusFilter, setStatusFilter] = useState<JobStatus | "all">("all");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [tick, setTick] = useState(0);

  // Notifications state
  const [prefs, setPrefs] = useState<NotificationPref[]>(DEFAULT_PREFS);
  const [notifications, setNotifications] = useState<JobNotification[]>(INITIAL_NOTIFICATIONS);
  const [bellOpen, setBellOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [highlightedJobId, setHighlightedJobId] = useState<string | null>(null);
  const [toast, setToast] = useState<JobNotification | null>(null);
  const [simIndex, setSimIndex] = useState(0);
  // Tracks jobs/sources whose status has flipped to "failed" in the demo session.
  // Lets the table row, summary counts og status-chip reflect samme tilstand som varselet.
  const [simulatedFailures, setSimulatedFailures] = useState<Record<string, { detail: string }>>({});

  const rowRefs = useRef<Map<string, HTMLTableRowElement | null>>(new Map());
  const registerRowRef = (id: string, el: HTMLTableRowElement | null) => {
    rowRefs.current.set(id, el);
  };

  // Apply simulated "failed"-overlay so notifikasjoner og table-rader er konsistente
  const videoJobs = useMemo(
    () => VIDEO_JOBS.map(j => simulatedFailures[j.id] ? { ...j, status: "failed" as JobStatus, detail: simulatedFailures[j.id].detail, duration: j.duration === "—" ? "0 m 02 s" : j.duration } : j),
    [simulatedFailures],
  );
  const scheduleRuns = useMemo(
    () => SCHEDULE_RUNS.map(j => simulatedFailures[j.id] ? { ...j, status: "failed" as JobStatus, detail: simulatedFailures[j.id].detail, duration: j.duration === "—" ? "0 m 02 s" : j.duration } : j),
    [simulatedFailures],
  );
  const syncSources = useMemo(
    () => SYNC_SOURCES.map(s => simulatedFailures[s.id] ? { ...s, status: "failed" as JobStatus, detail: simulatedFailures[s.id].detail, lastCheck: "akkurat nå", lastCheckMs: 0 } : s),
    [simulatedFailures],
  );

  const counts = useMemo(() => ({
    video:    { active: activeCount(videoJobs),     failed: failedCount(videoJobs),     total: videoJobs.length },
    schedule: { active: activeCount(scheduleRuns),  failed: failedCount(scheduleRuns),  total: scheduleRuns.length },
    sync:     { active: activeCount(syncSources),   failed: failedCount(syncSources),   total: syncSources.length },
  }), [videoJobs, scheduleRuns, syncSources]);

  const totalActive = counts.video.active + counts.schedule.active + counts.sync.active;
  const totalFailed = counts.video.failed + counts.schedule.failed + counts.sync.failed;
  const hasActive   = totalActive > 0;

  // Only count notifications matching prefs that have inApp = true (mirrors backend filter)
  const visibleNotifications = useMemo(
    () => notifications.filter(n => prefs.find(p => p.id === n.prefId)?.inApp ?? true),
    [notifications, prefs],
  );
  const unreadCount = visibleNotifications.filter(n => !n.read).length;
  const criticalUnreadCount = visibleNotifications.filter(n => !n.read && n.isCritical).length;

  // Auto-refresh ticker — only runs while there are active jobs
  useEffect(() => {
    if (!autoRefresh || !hasActive) return;
    const id = window.setInterval(() => setTick(t => t + 1), 4000);
    return () => window.clearInterval(id);
  }, [autoRefresh, hasActive]);

  // Auto-dismiss toast after 6s
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Clear row highlight after 4s so it's a transient cue
  useEffect(() => {
    if (!highlightedJobId) return;
    const id = window.setTimeout(() => setHighlightedJobId(null), 4000);
    return () => window.clearTimeout(id);
  }, [highlightedJobId]);

  const lastRefreshLabel = tick === 0 ? "for noen sekunder siden" : `for ${(tick * 4) % 60} s siden`;

  // Reset filter when switching tabs so the user always sees something
  function switchTab(next: TabId) {
    setTab(next);
    setStatusFilter("all");
  }

  function openNotification(n: JobNotification) {
    // Mark read
    setNotifications(curr => curr.map(x => x.id === n.id ? { ...x, read: true } : x));
    // Switch to right tab and clear status filter so the row is visible
    setTab(n.category);
    setStatusFilter("all");
    setBellOpen(false);
    setHighlightedJobId(n.jobId);
    // Scroll the row into view (defer so tab switch + render lands first)
    window.setTimeout(() => {
      const el = rowRefs.current.get(n.jobId);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }

  function markAllRead() {
    setNotifications(curr => curr.map(n => ({ ...n, read: true })));
  }

  function updatePref(id: string, patch: Partial<NotificationPref>) {
    setPrefs(curr => curr.map(p => p.id === id ? { ...p, ...patch } : p));
  }

  function simulateNewFailure() {
    const tmpl = SIMULATED_FAILURES[simIndex % SIMULATED_FAILURES.length];
    setSimIndex(i => i + 1);
    const pref = prefs.find(p => p.id === tmpl.prefId);
    const newNotif: JobNotification = {
      ...tmpl,
      id: `ntf_${Date.now()}`,
      time: "akkurat nå",
      timeMs: 0,
      read: false,
      // emailSent reflects whether e-mail would actually go out per current pref
      emailSent: tmpl.emailSent && (pref?.email ?? false),
    };
    setNotifications(curr => [newNotif, ...curr]);
    // Flip the matching job/source row to "failed" so notification + table stay in sync
    setSimulatedFailures(curr => ({ ...curr, [tmpl.jobId]: { detail: tmpl.detail } }));
    // Only fire toast if user wants in-app for this source
    if (pref?.inApp ?? true) {
      setToast(newNotif);
    }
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
            <div className="text-[11px] font-semibold text-stone-100 leading-tight">Ditt Produkt</div>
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
          <button
            type="button"
            onClick={() => setBellOpen(true)}
            className="relative w-6 h-6 flex items-center justify-center hover:bg-stone-800"
            data-testid="button-sidebar-bell"
            title="Drifts-varsler"
          >
            {unreadCount > 0
              ? <BellRing className="w-3.5 h-3.5 text-amber-400" />
              : <Bell className="w-3.5 h-3.5 text-stone-500" />}
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-1 text-[8px] font-bold leading-[14px] text-center text-white bg-red-600">
                {unreadCount}
              </span>
            )}
          </button>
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
                <button
                  type="button"
                  onClick={simulateNewFailure}
                  className="px-2.5 py-1.5 border border-amber-300 bg-amber-50 hover:bg-amber-100 inline-flex items-center gap-1.5 text-[11px] text-amber-900"
                  data-testid="button-simulate-failure"
                  title="Simuler at en ny bakgrunns-jobb feiler"
                >
                  <Zap className="w-3 h-3" /> Simuler ny feil
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setBellOpen(o => !o)}
                    className={`relative px-2.5 py-1.5 border inline-flex items-center gap-1.5 text-[11px] ${unreadCount > 0 ? "border-red-300 bg-red-50 text-red-900 hover:bg-red-100" : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"}`}
                    data-testid="button-header-bell"
                  >
                    {unreadCount > 0 ? <BellRing className="w-3 h-3" /> : <Bell className="w-3 h-3" />}
                    Varsler
                    {unreadCount > 0 && (
                      <span className="ml-0.5 min-w-[16px] h-[16px] px-1 text-[9px] font-bold leading-[16px] text-center text-white bg-red-600 tabular-nums" data-testid="badge-bell-unread">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                  {bellOpen && (
                    <NotificationDropdown
                      notifications={visibleNotifications}
                      prefs={prefs}
                      onOpen={openNotification}
                      onMarkAllRead={markAllRead}
                      onOpenPrefs={() => { setBellOpen(false); setPrefsOpen(true); }}
                      onClose={() => setBellOpen(false)}
                      criticalUnreadCount={criticalUnreadCount}
                    />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPrefsOpen(true)}
                  className="px-2.5 py-1.5 border border-stone-200 hover:bg-stone-50 inline-flex items-center gap-1.5 text-[11px] text-stone-700"
                  data-testid="button-open-notification-prefs"
                  title="Velg per kilde / jobb-type hvilke varsler du vil ha"
                >
                  <Settings2 className="w-3 h-3" /> Varsel-innstillinger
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
              rows={videoJobs}
              columns={VIDEO_COLUMNS}
              statusFilter={statusFilter}
              render={(r) => VideoJobRow(r as BaseJob)}
              emptyHint="Ingen render-jobber matcher filteret. Justér status-filteret over."
              highlightId={highlightedJobId}
              registerRowRef={registerRowRef}
            />
          )}
          {tab === "schedule" && (
            <DriftsKoTabell
              kind="schedule"
              rows={scheduleRuns}
              columns={SCHEDULE_COLUMNS}
              statusFilter={statusFilter}
              render={(r) => ScheduleRunRow(r as BaseJob)}
              emptyHint="Ingen kjøringer matcher filteret. Justér status-filteret over."
              highlightId={highlightedJobId}
              registerRowRef={registerRowRef}
            />
          )}
          {tab === "sync" && (
            <DriftsKoTabell
              kind="sync"
              rows={syncSources}
              columns={SYNC_COLUMNS}
              statusFilter={statusFilter}
              render={(r) => SyncRow(r as SyncSource)}
              emptyHint="Ingen kilder matcher filteret."
              highlightId={highlightedJobId}
              registerRowRef={registerRowRef}
            />
          )}

          {/* FOOTER NOTE */}
          <div className="flex items-center justify-between text-[10px] text-stone-500 pt-1">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5"><Zap className="w-3 h-3" /> Auto-refresh kjører kun mens det finnes aktive jobber</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-3 h-3 text-green-600" /> Henter ekte data fra <span className="font-mono">video_render_jobs</span>, <span className="font-mono">schedule_runs</span> og <span className="font-mono">source_health_checks</span> — inkl. <span className="font-mono">progress</span> og <span className="font-mono">eta</span></span>
            </div>
            <span className="font-mono">v 1.0 · MatrixCore Drift</span>
          </div>
        </div>
      </div>

      {/* PREFERENCES DRAWER */}
      {prefsOpen && (
        <PrefsDrawer
          prefs={prefs}
          onChange={updatePref}
          onClose={() => setPrefsOpen(false)}
        />
      )}

      {/* TOAST */}
      {toast && (
        <ToastVarsel
          n={toast}
          onOpen={() => { openNotification(toast); setToast(null); }}
          onDismiss={() => setToast(null)}
        />
      )}
    </div>
  );
}

// ---------- Subcomponents that depend on state from Driftsko (defined outside for clarity) ----------

function NotificationDropdown({
  notifications, prefs, onOpen, onMarkAllRead, onOpenPrefs, onClose, criticalUnreadCount,
}: {
  notifications: JobNotification[];
  prefs: NotificationPref[];
  onOpen: (n: JobNotification) => void;
  onMarkAllRead: () => void;
  onOpenPrefs: () => void;
  onClose: () => void;
  criticalUnreadCount: number;
}) {
  const unread = notifications.filter(n => !n.read);
  const recent = [...notifications].sort((a, b) => a.timeMs - b.timeMs).slice(0, 8);
  return (
    <>
      {/* click-away overlay */}
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        className="absolute right-0 top-full mt-1 w-[380px] bg-white border border-stone-200 shadow-lg z-50"
        data-testid="dropdown-notifications"
      >
        <div className="px-3 py-2 border-b border-stone-200 flex items-center justify-between bg-stone-50">
          <div className="flex items-center gap-2">
            <Inbox className="w-3.5 h-3.5 text-stone-700" />
            <span className="text-[12px] font-semibold text-stone-900">Drifts-varsler</span>
            {unread.length > 0 && (
              <span className="text-[9px] px-1.5 py-0.5 bg-red-600 text-white font-bold tabular-nums">{unread.length} nye</span>
            )}
          </div>
          <button
            onClick={onMarkAllRead}
            className="text-[10px] text-stone-600 hover:text-stone-900 underline-offset-2 hover:underline"
            data-testid="button-mark-all-read"
          >
            Merk alle som lest
          </button>
        </div>

        {criticalUnreadCount > 0 && (
          <div className="px-3 py-1.5 border-b border-red-100 bg-red-50 flex items-center gap-1.5 text-[10px] text-red-800">
            <ShieldAlert className="w-3 h-3" />
            <span><strong>{criticalUnreadCount} kritiske varsler</strong> · e-post er sendt til driftsansvarlige</span>
          </div>
        )}

        <div className="max-h-[420px] overflow-y-auto">
          {recent.length === 0 && (
            <div className="px-3 py-8 text-center text-[11px] text-stone-500 flex flex-col items-center gap-1.5">
              <BellOff className="w-4 h-4 text-stone-400" />
              Ingen varsler akkurat nå.
            </div>
          )}
          {recent.map(n => (
            <NotificationItem key={n.id} n={n} onOpen={onOpen} prefs={prefs} />
          ))}
        </div>

        <div className="px-3 py-2 border-t border-stone-200 flex items-center justify-between bg-stone-50">
          <button
            onClick={onOpenPrefs}
            className="text-[10px] text-stone-700 hover:text-stone-900 inline-flex items-center gap-1"
            data-testid="button-dropdown-open-prefs"
          >
            <Settings2 className="w-3 h-3" /> Velg hva du vil varsles om
          </button>
          <span className="text-[9px] text-stone-500 font-mono">/api/admin/notifications</span>
        </div>
      </div>
    </>
  );
}

function PrefsDrawer({
  prefs, onChange, onClose,
}: {
  prefs: NotificationPref[];
  onChange: (id: string, patch: Partial<NotificationPref>) => void;
  onClose: () => void;
}) {
  const grouped = (["video", "schedule", "sync"] as PrefCategory[]).map(cat => ({
    cat,
    items: prefs.filter(p => p.category === cat),
  }));
  const totalInApp = prefs.filter(p => p.inApp).length;
  const totalEmail = prefs.filter(p => p.email).length;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="drawer-notification-prefs">
      <button
        type="button"
        aria-label="Lukk"
        className="flex-1 bg-stone-900/40"
        onClick={onClose}
      />
      <div className="w-[460px] bg-white border-l border-stone-200 flex flex-col shadow-xl">
        <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between">
          <div>
            <div className="text-[9px] uppercase tracking-wider text-stone-500 mb-1 inline-flex items-center gap-1">
              <Settings2 className="w-3 h-3" /> Varsler
            </div>
            <h2 className="text-[15px] font-semibold text-stone-900">Velg varsler per kilde</h2>
            <p className="text-[11px] text-stone-500 mt-0.5">
              Når en jobb går fra <span className="font-medium text-stone-700">kjører</span> eller <span className="font-medium text-stone-700">i kø</span> til
              <span className="font-medium text-red-700"> feilet</span>, sendes valgt varsel.
              Kritiske kilder (Stripe-synk, SMS-flow, Hero-render) anbefales med e-post.
            </p>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-stone-100" data-testid="button-close-prefs">
            <X className="w-4 h-4 text-stone-600" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-stone-100 grid grid-cols-2 gap-3">
          <div className="bg-stone-50 border border-stone-200 px-3 py-2">
            <div className="text-[9px] uppercase tracking-wider text-stone-500">In-app</div>
            <div className="text-[14px] font-semibold text-stone-900 tabular-nums">{totalInApp} <span className="text-[10px] text-stone-400 font-normal">/ {prefs.length} kilder</span></div>
          </div>
          <div className="bg-stone-50 border border-stone-200 px-3 py-2">
            <div className="text-[9px] uppercase tracking-wider text-stone-500">E-post</div>
            <div className="text-[14px] font-semibold text-stone-900 tabular-nums">{totalEmail} <span className="text-[10px] text-stone-400 font-normal">/ {prefs.length} kilder</span></div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {grouped.map(g => {
            const Icon = PREF_CATEGORY_ICON[g.cat];
            return (
              <div key={g.cat} className="border-b border-stone-100">
                <div className="px-5 py-2 bg-stone-50 flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5 text-stone-700" strokeWidth={1.5} />
                  <span className="text-[11px] font-semibold text-stone-900">{PREF_CATEGORY_LABEL[g.cat]}</span>
                  <span className="text-[10px] text-stone-500">· {g.items.length} kilder</span>
                </div>
                <div className="grid grid-cols-[1fr_70px_70px] gap-3 items-center px-3 py-1.5 border-t border-stone-100 bg-white">
                  <span className="text-[9px] uppercase tracking-wider text-stone-500">Kilde / jobb-type</span>
                  <span className="text-[9px] uppercase tracking-wider text-stone-500 text-center">In-app</span>
                  <span className="text-[9px] uppercase tracking-wider text-stone-500 text-center">E-post</span>
                </div>
                <div>
                  {g.items.map(p => (
                    <PrefsRow
                      key={p.id}
                      pref={p}
                      onChange={(patch) => onChange(p.id, patch)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-stone-200 bg-stone-50 flex items-center justify-between">
          <span className="text-[10px] text-stone-500 inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3 h-3 text-green-600" /> Lagres automatisk i preferanse-tabellen
          </span>
          <button
            onClick={onClose}
            className="px-3 py-1.5 bg-stone-900 text-white text-[11px] hover:bg-stone-800"
            data-testid="button-prefs-done"
          >
            Ferdig
          </button>
        </div>
      </div>
    </div>
  );
}

function ToastVarsel({
  n, onOpen, onDismiss,
}: {
  n: JobNotification;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className="fixed bottom-6 right-6 z-[60] w-[380px] bg-white border-l-4 border border-stone-200 shadow-2xl"
      style={{ borderLeftColor: n.isCritical ? "#dc2626" : "#D4AF37" }}
      data-testid="toast-job-failed"
    >
      <div className="flex items-start gap-3 p-3">
        <div className={`w-8 h-8 flex items-center justify-center flex-shrink-0 ${n.isCritical ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
          {n.isCritical ? <ShieldAlert className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            <span className="text-[9px] uppercase tracking-wider font-semibold text-stone-700">
              {n.isCritical ? "Kritisk · jobb feilet" : "Bakgrunns-jobb feilet"}
            </span>
          </div>
          <div className="text-[12px] font-semibold text-stone-900 leading-tight">{n.title}</div>
          <div className="text-[11px] text-stone-600 mt-0.5 leading-snug">{n.detail}</div>
          <div className="flex items-center gap-3 mt-2">
            <button
              onClick={onOpen}
              className="text-[11px] px-2.5 py-1 bg-stone-900 text-white hover:bg-stone-800 inline-flex items-center gap-1.5"
              data-testid="button-toast-open"
            >
              Åpne i Driftskøen <ChevronRight className="w-3 h-3" />
            </button>
            {n.emailSent && (
              <span className="text-[10px] text-stone-500 inline-flex items-center gap-1">
                <AtSign className="w-3 h-3" /> e-post sendt
              </span>
            )}
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="p-1 hover:bg-stone-100 text-stone-500 flex-shrink-0"
          data-testid="button-toast-dismiss"
          aria-label="Lukk varsel"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default Driftsko;
