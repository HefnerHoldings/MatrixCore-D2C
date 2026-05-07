import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Ban,
  Database,
  ExternalLink,
  FileText,
  Film,
  Filter,
  Globe,
  ListChecks,
  Mail,
  Megaphone,
  Plug,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  X,
  Zap,
  CheckCircle2,
  Play,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ACCENTS,
  NerveShell,
  matrixcoreNav,
} from "./_shell";
import { StudioRenderKoContent } from "./StudioRenderKo";
import { useToast } from "@/hooks/use-toast";
import {
  formatRelative,
  useCancelScheduleRun,
  useCancelScheduleRunsBulk,
  useRenderJobs,
  useRenderQueue,
  useRetryScheduleRun,
  useScheduleRunHistory,
  useScheduleRunsRecent,
  useSourceHealthSummary,
  useWooSyncStatus,
  adminModulesApi,
  fetchJson,
  type RenderJobRow,
  type RenderJobStatus,
  type ScheduleRunHistoryRow,
  type ScheduleRunRow,
  type ScheduleRunStatus,
  type SourceHealthSummaryRow,
} from "@/hooks/useAdminApi";
import {
  DriftQualityBar,
  DriftStatusChip,
  DriftsKoTabell,
  type DriftColumn,
  type DriftJobStatus,
  type DriftSelection,
} from "@/components/admin/DriftsKoTabell";
import { AdminEmptyState } from "./_states";

import { useTranslation } from "react-i18next";
const GOLD = "#D4AF37";
const accent = ACCENTS.amber;

// ---------- status-mapping ----------
function videoStatusToDrift(s: RenderJobStatus): DriftJobStatus {
  switch (s) {
    case "pending": return "queued";
    case "processing": return "running";
    case "completed": return "succeeded";
    case "failed": return "failed";
    case "cancelled": return "cancelled";
  }
}
function scheduleStatusToDrift(s: ScheduleRunStatus): DriftJobStatus {
  switch (s) {
    case "queued":
    case "scheduled":
    case "dispatching":
      return "queued";
    case "running": return "running";
    case "completed": return "succeeded";
    case "failed": return "failed";
    case "cancelled": return "cancelled";
  }
}

// Task #438 — En schedule-run kan avbrytes så lenge den ikke har nådd en
// terminal tilstand. Speiler `CANCELLABLE_STATUSES` i
// server/routes/schedule-runs.ts; UI skjuler/disabler avbryt-handlingen
// når denne returnerer false så vi ikke trigger 409 unødvendig.
function canCancelSchedule(status: ScheduleRunStatus): boolean {
  return status === "queued" || status === "scheduled" || status === "dispatching" || status === "running";
}
function sourceStatusToDrift(s: SourceHealthSummaryRow["status"]): DriftJobStatus {
  switch (s) {
    case "ok": return "succeeded";
    case "warn": return "succeeded";
    case "crit": return "failed";
    // "unknown" = aldri kjørt eller mangler data. Backend (server/routes/
    // sidebar-counts.ts → matrixcore.driftsko) ekskluderer disse fra
    // "aktive jobber"-aggregatet, så vi mapper til en terminal/nøytral
    // status (`cancelled`) heller enn `queued`. Det forhindrer at "Aktive
    // nå"-KPIen og fane-badgen i UI inflateres og divergerer fra side-
    // panelets badge.
    case "unknown": return "cancelled";
  }
}

// ---------- formatters ----------
function formatDuration(start: string | null | undefined, end: string | null | undefined): string {
  if (!start || !end) return "—";
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  const rest = sec % 60;
  return rest > 0 ? `${min} m ${String(rest).padStart(2, "0")} s` : `${min} m`;
}

function formatNok(value: number | null | undefined): string {
  if (value == null) return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n) + " kr";
}

function shortId(id: string): string {
  return id.length > 10 ? id.slice(-10) : id;
}

// ---------- schedule run kind detection ----------
type ScheduleKind = "blueprint" | "rapport" | "sms" | "annet";
const SCHEDULE_KIND_META: Record<ScheduleKind, { label: string; icon: typeof FileText; color: string }> = {
  blueprint: { label: "Artikkel", icon: FileText, color: "text-violet-700 bg-violet-100" },
  rapport:   { label: t("driftsko:rapport"),  icon: BarChart3, color: "text-blue-700 bg-blue-100" },
  sms:       { label: "SMS-flow", icon: Mail,      color: "text-pink-700 bg-pink-100" },
  annet:     { label: t("driftsko:kjoering"),  icon: ListChecks, color: "text-stone-700 bg-stone-200" },
};

function detectScheduleKind(row: ScheduleRunRow): ScheduleKind {
  if (row.articleId || row.articleTitle) return "blueprint";
  const snap = row.settingsSnapshot ?? null;
  const snapKind = typeof snap?.kind === "string" ? snap.kind.toLowerCase() : "";
  if (snapKind.includes("sms")) return "sms";
  if (snapKind.includes("rapport") || snapKind.includes("report")) return "rapport";
  if ((row.mode ?? "").toLowerCase() === "weekly") return "rapport";
  return "annet";
}

function scheduleTitle(row: ScheduleRunRow): string {
  if (row.articleTitle) return row.articleTitle;
  if (row.keyword) return row.keyword;
  const snap = row.settingsSnapshot ?? null;
  const snapTitle = typeof snap?.title === "string" ? snap.title : null;
  if (snapTitle) return snapTitle;
  const modeLbl = row.mode ? row.mode.charAt(0).toUpperCase() + row.mode.slice(1) : t("driftsko:kjoering");
  return `${modeLbl} · ${shortId(row.id)}`;
}

// Task #436 — finn beste output-URL for en kjøring (artikkel, eksplisitt
// outputUrl i settings_snapshot, eller null hvis ingen artefakt enda).
// Brukes både av drawer-headerens "Åpne resultat"-CTA og hver historikk-rad.
function scheduleOutputUrl(
  row: { articleId?: string | null; settingsSnapshot?: Record<string, unknown> | null },
): string | null {
  if (row.articleId) return `/admin/artikkel/${row.articleId}`;
  const snap = row.settingsSnapshot ?? null;
  if (snap && typeof snap === "object") {
    const direct = snap.outputUrl;
    if (typeof direct === "string" && direct.trim()) return direct;
    const reportUrl = snap.reportUrl;
    if (typeof reportUrl === "string" && reportUrl.trim()) return reportUrl;
  }
  return null;
}

// ---------- source icon ----------
function iconForSource(sourceId: string, label: string | null): typeof Globe {
  const id = sourceId.toLowerCase();
  const lab = (label ?? "").toLowerCase();
  if (id.includes("woo") || lab.includes("woo")) return ShoppingBag;
  if (id.includes("wp") || lab.includes("wordpress")) return FileText;
  if (id.includes("klaviyo") || lab.includes("klaviyo") || lab.includes("mail")) return Mail;
  if (id.includes("ga") || lab.includes("analytics")) return BarChart3;
  if (id.includes("meta") || lab.includes("meta") || lab.includes("facebook")) return Megaphone;
  if (id.includes("stripe") || lab.includes("stripe")) return Database;
  if (id.includes("bring") || lab.includes("bring") || lab.includes("frakt")) return Globe;
  return Plug;
}

function sourceLabel(row: SourceHealthSummaryRow): string {
  return row.label?.trim() || row.sourceId;
}

function sourceKind(row: SourceHealthSummaryRow): string {
  const id = row.sourceId.toLowerCase();
  if (id.startsWith("site-")) return "Sider & innhold";
  if (id.startsWith("conn-meta")) return "Annonser & innsikt";
  if (id.startsWith("conn-google")) return "Annonser & innsikt";
  if (id.startsWith("conn-tiktok")) return "Annonser & innsikt";
  if (id.startsWith("conn-")) return "Plattform-kobling";
  return "Integrasjon";
}

// ---------- columns ----------
// VIDEO_COLUMNS er fjernet — Video-fanen rendres av <StudioRenderKoContent />
// som har sin egen tabell-definisjon. Vi beholder kun schedule/sync-kolonner.
const SCHEDULE_COLUMNS: DriftColumn[] = [
  { key: "type",     label: t("driftsko:kjoering") },
  { key: "status",   label: "Status",     w: "w-[110px]" },
  { key: "created",  label: "Opprettet",  w: "w-[140px]" },
  { key: "duration", label: "Varighet",   w: "w-[100px]" },
  { key: "cost",     label: "Kostnad",    w: "w-[100px]" },
  { key: "quality",  label: "Kvalitet",   w: "w-[110px]" },
  { key: "act",      label: "",           w: "w-[200px]", align: "right" },
];

const SYNC_COLUMNS: DriftColumn[] = [
  { key: "src",      label: "Kilde" },
  { key: "status",   label: "Status",      w: "w-[110px]" },
  { key: "last",     label: "Siste sjekk", w: "w-[140px]" },
  { key: "items",    label: "Resultat" },
  { key: "act",      label: "",            w: "w-[230px]", align: "right" },
];

const STATUS_FILTERS: { id: DriftJobStatus | "all"; label: string }[] = [
  { id: "all",       label: t("driftsko:alle") },
  { id: "running",   label: t("driftsko:kjoerer") },
  { id: "queued",    label: t("driftsko:iKoe") },
  { id: "failed",    label: "Feilet" },
  { id: "succeeded", label: "OK" },
  { id: "cancelled", label: "Avbrutt" },
];

// ---------- row types (drift-mapped) ----------
interface VideoDriftRow { id: string; status: DriftJobStatus; raw: RenderJobRow }
interface ScheduleDriftRow { id: string; status: DriftJobStatus; raw: ScheduleRunRow }
interface SyncDriftRow {
  id: string;
  status: DriftJobStatus;
  raw: SourceHealthSummaryRow;
  name: string;
  kind: string;
  lastCheck: string;
  items: string;
  detail: string | null;
  icon: typeof Globe;
  isWoo?: boolean;
}

type TabId = "video" | "schedule" | "sync";

function ActionBtn({
  onClick,
  icon,
  label,
  testId,
  disabled,
  intent = "neutral",
}: {
  onClick: () => void;
  icon: ReactNode;
  label: string;
  testId: string;
  disabled?: boolean;
  intent?: "neutral" | "danger";
}) {
  const cls =
    intent === "danger"
      ? "text-red-700 hover:bg-red-50"
      : "text-stone-700 hover:bg-stone-100";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`text-[10px] px-1.5 py-1 inline-flex items-center gap-1 ${cls} disabled:opacity-50 disabled:pointer-events-none`}
      data-testid={testId}
    >
      {icon} {label}
    </button>
  );
}

export default function Driftsko() {
  const { toast } = useToast();

  const [tab, setTab] = useState<TabId>("video");
  const [statusFilter, setStatusFilter] = useState<DriftJobStatus | "all">("all");
  const [tickSec, setTickSec] = useState(0);
  const [openSchedule, setOpenSchedule] = useState<ScheduleRunRow | null>(null);
  const [healthCheckRunning, setHealthCheckRunning] = useState<string | null>(null);

  // ---------- data ----------
  // Source-health polling gates på aktive video/schedule/woo-jobber slik at
  // auto-refresh kun skjer når noe faktisk er i kø/kjører (Task #429-krav).
  const videoQ = useRenderJobs({ limit: 100 });
  const queueQ = useRenderQueue();
  const scheduleQ = useScheduleRunsRecent(100);
  const wooQ = useWooSyncStatus();

  // Mellomliggende beregning: er noe aktivt i video/schedule/woo nå? Dette
  // brukes som "enabled"-gate for source-health-pollingen rett under, slik at
  // hooken ikke bombarderer serveren når køen er tom.
  const nonSourceActive = useMemo(() => {
    const v = (videoQ.data ?? []).some(
      (r) => r.status === "pending" || r.status === "processing",
    );
    const s = (scheduleQ.data ?? []).some(
      (r) =>
        r.status === "queued" ||
        r.status === "scheduled" ||
        r.status === "dispatching" ||
        r.status === "running",
    );
    // Woo-aktiv-sett må matche backend-aggregeringen i sidebar-counts.ts
    // (running/pending/partial) så fane-badge og side-badge ikke divergerer.
    const wooStatus = wooQ.data?.latest?.status;
    const w =
      wooStatus === "running" ||
      wooStatus === "pending" ||
      wooStatus === "partial";
    return v || s || w;
  }, [videoQ.data, scheduleQ.data, wooQ.data]);

  const sourcesQ = useSourceHealthSummary({
    refetchInterval: nonSourceActive ? 60_000 : false,
  });

  // Render-job retry/cancel mutations bor i StudioRenderKoContent (som
  // Video-fanen reuser), så vi trenger dem ikke på dette nivået lenger.
  const retrySchedule = useRetryScheduleRun();
  const cancelSchedule = useCancelScheduleRun();
  const cancelScheduleBulk = useCancelScheduleRunsBulk();

  // Multi-select for schedule-tabben (Task #438). Bruker Set for O(1)
  // toggles. Konfirm-dialogen er en eksklusiv diskriminator: enten "single"
  // (med raden) eller "bulk" (med utvalgte ID-er) — null = lukket.
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<Set<string>>(() => new Set());
  const [cancelConfirm, setCancelConfirm] = useState<
    | { kind: "single"; row: ScheduleRunRow }
    | { kind: "bulk"; ids: string[] }
    | null
  >(null);

  const videoRows: VideoDriftRow[] = useMemo(
    () => (videoQ.data ?? []).map((r) => ({
      id: r.id,
      status: videoStatusToDrift(r.status),
      raw: r,
    })),
    [videoQ.data],
  );

  const scheduleRows: ScheduleDriftRow[] = useMemo(
    () => (scheduleQ.data ?? []).map((r) => ({
      id: r.id,
      status: scheduleStatusToDrift(r.status),
      raw: r,
    })),
    [scheduleQ.data],
  );

  const syncRows: SyncDriftRow[] = useMemo(() => {
    const out: SyncDriftRow[] = [];
    // Woo-sync (egen rad fra woo_sync_log)
    const wooLatest = wooQ.data?.latest;
    if (wooLatest) {
      const wooDriftStatus: DriftJobStatus =
        wooLatest.status === "running" || wooLatest.status === "pending"
          ? "running"
          : wooLatest.status === "success"
            ? "succeeded"
            : wooLatest.status === "failed"
              ? "failed"
              : "queued";
      out.push({
        id: `woo-${wooLatest.id}`,
        status: wooDriftStatus,
        raw: {
          sourceId: "woo",
          status: wooDriftStatus === "succeeded" ? "ok" : wooDriftStatus === "failed" ? "crit" : "warn",
          consecutiveErrors: 0,
          lastRunAt: wooLatest.startedAt,
          note: wooLatest.errors,
          label: "WooCommerce",
        },
        name: "WooCommerce",
        kind: `Synk · ${wooLatest.syncType}`,
        lastCheck: formatRelative(wooLatest.startedAt),
        items: wooLatest.recordsProcessed != null
          ? `${wooLatest.recordsProcessed} rader`
          : "—",
        detail: wooLatest.errors,
        icon: ShoppingBag,
        isWoo: true,
      });
    }
    // Source-health-rader
    for (const r of sourcesQ.data?.rows ?? []) {
      out.push({
        id: r.sourceId,
        status: sourceStatusToDrift(r.status),
        raw: r,
        name: sourceLabel(r),
        kind: sourceKind(r),
        lastCheck: r.lastRunAt ? formatRelative(r.lastRunAt) : t("driftsko:ikkeKjoert"),
        items: r.consecutiveErrors > 0
          ? t("driftsko:rconsecutiveErrorsFeilPaaRad", { rconsecutiveErrors: r.consecutiveErrors })
          : "OK",
        detail: r.note,
        icon: iconForSource(r.sourceId, r.label),
      });
    }
    return out;
  }, [wooQ.data, sourcesQ.data]);

  // ---------- counts ----------
  const counts = useMemo(() => {
    const count = (rows: { status: DriftJobStatus }[]) => ({
      active: rows.filter((r) => r.status === "running" || r.status === "queued").length,
      failed: rows.filter((r) => r.status === "failed").length,
      total: rows.length,
    });
    return {
      video: count(videoRows),
      schedule: count(scheduleRows),
      sync: count(syncRows),
    };
  }, [videoRows, scheduleRows, syncRows]);

  const totalActive = counts.video.active + counts.schedule.active + counts.sync.active;
  const totalFailed = counts.video.failed + counts.schedule.failed + counts.sync.failed;
  const hasActive = totalActive > 0;

  // ---------- auto-refresh ticker (kosmetisk "sist oppdatert"-display) ----------
  // Kjører kun mens minst én jobb er aktiv — i tråd med Task #429-kravet om at
  // auto-refresh skal gå "ONLY while active jobs exist".
  useEffect(() => {
    if (!hasActive) return;
    const id = window.setInterval(() => setTickSec((t) => t + 4), 4000);
    return () => window.clearInterval(id);
  }, [hasActive]);

  useEffect(() => { setTickSec(0); }, [hasActive]);

  const lastRefreshLabel = tickSec === 0 ? t("driftsko:akkuratNaa") : t("driftsko:forSekundSiden", { sec: tickSec % 60 });

  function switchTab(next: TabId) {
    setTab(next);
    setStatusFilter("all");
    // Bytt fane = nullstill multi-select (vi viser bare bulk-toolbar på
    // schedule-tabben uansett, men dette holder utvalget rent ved retur).
    setSelectedScheduleIds(new Set());
  }

  // Rydd opp utvalget når kjøringer forsvinner fra listen, eller når en valgt
  // rad har gått til en ikke-avbrytbar tilstand (typisk via 5-sek pollingen).
  // Hindrer at "X valgt"-pillen viser ID-er som ikke lenger kan bulk-handles.
  useEffect(() => {
    if (selectedScheduleIds.size === 0) return;
    const cancellableIds = new Set(
      (scheduleQ.data ?? [])
        .filter((r) => canCancelSchedule(r.status))
        .map((r) => r.id),
    );
    let changed = false;
    const next = new Set<string>();
    for (const id of selectedScheduleIds) {
      if (cancellableIds.has(id)) {
        next.add(id);
      } else {
        changed = true;
      }
    }
    if (changed) setSelectedScheduleIds(next);
  }, [scheduleQ.data, selectedScheduleIds]);

  function refreshAll() {
    videoQ.refetch();
    queueQ.refetch();
    scheduleQ.refetch();
    sourcesQ.refetch();
    wooQ.refetch();
    setTickSec(0);
  }

  // ---------- handlers ----------
  // (Video-handlers er fjernet — StudioRenderKoContent håndterer retry/cancel
  // for render-jobber selv via egne hooks.)
  function onRetrySchedule(row: ScheduleDriftRow) {
    retrySchedule.mutate(
      { id: row.raw.id },
      {
        onSuccess: () => toast({ title: t("driftsko:kjoeringLagtIKoePaa"), description: shortId(row.raw.id) }),
        onError: (err) => toast({ title: "Retry feilet", description: err.message, variant: "destructive" }),
      },
    );
  }

  // Task #438 — Avbryt-handlinger. Vi konfirmer alltid (også enkel) for å
  // unngå at en bom-klikk i en travel kø dreper en jobb. Etter avbryt nuller
  // vi utvalget og inval. cachen via mutation-onSuccess.
  function requestCancelSingle(row: ScheduleRunRow) {
    setCancelConfirm({ kind: "single", row });
  }
  function requestCancelBulk() {
    if (selectedScheduleIds.size === 0) return;
    setCancelConfirm({ kind: "bulk", ids: Array.from(selectedScheduleIds) });
  }
  function executeCancelConfirm() {
    if (!cancelConfirm) return;
    if (cancelConfirm.kind === "single") {
      const row = cancelConfirm.row;
      cancelSchedule.mutate(
        { id: row.id },
        {
          onSuccess: () => {
            toast({ title: t("driftsko:kjoeringAvbrutt"), description: shortId(row.id) });
            setSelectedScheduleIds((prev) => {
              if (!prev.has(row.id)) return prev;
              const next = new Set(prev);
              next.delete(row.id);
              return next;
            });
            setOpenSchedule((cur) => (cur && cur.id === row.id ? null : cur));
          },
          onError: (err) =>
            toast({ title: t("driftsko:avbrytFeilet"), description: err.message, variant: "destructive" }),
          onSettled: () => setCancelConfirm(null),
        },
      );
    } else {
      const ids = cancelConfirm.ids;
      cancelScheduleBulk.mutate(
        { ids },
        {
          onSuccess: (result) => {
            const skippedCount = result.skipped.length;
            toast({
              title: t("driftsko:resultcancelledKjoeringErAvbrutt", { resultcancelled: result.cancelled }),
              description:
                skippedCount > 0
                  ? `${skippedCount} ble hoppet over (status endret seg eller var allerede ferdig).`
                  : `Av ${result.requested} valgte.`,
              variant: skippedCount > 0 && result.cancelled === 0 ? "destructive" : "default",
            });
            setSelectedScheduleIds(new Set());
          },
          onError: (err) =>
            toast({ title: t("driftsko:bulkAvbrytFeilet"), description: err.message, variant: "destructive" }),
          onSettled: () => setCancelConfirm(null),
        },
      );
    }
  }

  // Selection-handlere som DriftsKoTabell konsumerer.
  const scheduleSelection: DriftSelection<ScheduleDriftRow> = {
    selectedIds: selectedScheduleIds,
    isSelectable: (row) => canCancelSchedule(row.raw.status),
    onToggle: (row) => {
      setSelectedScheduleIds((prev) => {
        const next = new Set(prev);
        if (next.has(row.id)) next.delete(row.id);
        else next.add(row.id);
        return next;
      });
    },
    onToggleAll: (rows) => {
      setSelectedScheduleIds((prev) => {
        const allSelected = rows.length > 0 && rows.every((r) => prev.has(r.id));
        if (allSelected) {
          // Av-velg de synlige raden, behold evt. utenfor-filter-utvalg
          const next = new Set(prev);
          for (const r of rows) next.delete(r.id);
          return next;
        }
        const next = new Set(prev);
        for (const r of rows) next.add(r.id);
        return next;
      });
    },
  };
  async function onCheckSourceNow(row: SyncDriftRow) {
    if (row.isWoo) {
      toast({ title: "Woo-sync startes ikke herfra", description: "Bruk Koblinger → WooCommerce." });
      return;
    }
    setHealthCheckRunning(row.id);
    try {
      const res = await adminModulesApi.testSourceHealthNow(row.raw.sourceId);
      toast({
        title: `Helse-sjekk: ${res.status.toUpperCase()}`,
        description: res.note || t("driftsko:sjekkFullfoert"),
        variant: res.status === "crit" ? "destructive" : "default",
      });
      sourcesQ.refetch();
    } catch (err) {
      toast({
        title: t("driftsko:kunneIkkeKjoereSjekk"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setHealthCheckRunning(null);
    }
  }

  // ---------- rendering ----------
  // renderVideoRow er fjernet — Video-fanen rendres av <StudioRenderKoContent />.
  function renderScheduleRow(row: ScheduleDriftRow): ReactNode[] {
    const r = row.raw;
    const k = SCHEDULE_KIND_META[detectScheduleKind(r)];
    const Icon = k.icon;
    const cost = r.costActualNok ?? r.costEstimatedNok;
    const quality = r.qualityAvg;
    return [
      <div className="flex items-start gap-2" key="t">
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 ${k.color} text-[9px] font-medium uppercase tracking-wider mt-0.5`}>
          <Icon className="w-2.5 h-2.5" /> {k.label}
        </span>
        <div className="flex flex-col min-w-0">
          <span className="text-[11px] text-stone-900 font-medium leading-tight truncate">
            {scheduleTitle(r)}
          </span>
          {r.errorMessage && (
            <span className="text-[10px] text-red-600 leading-tight mt-0.5">{r.errorMessage}</span>
          )}
          <span className="text-[10px] text-stone-400 font-mono leading-tight mt-0.5">
            {shortId(r.id)}
          </span>
        </div>
      </div>,
      <DriftStatusChip status={row.status} />,
      <span className="text-[11px] text-stone-700">{formatRelative(r.startedAt)}</span>,
      <span className="text-[11px] text-stone-900 font-medium">
        {formatDuration(r.startedAt, r.completedAt)}
      </span>,
      <span className="text-[11px] text-stone-700">{formatNok(cost)}</span>,
      quality != null
        ? <DriftQualityBar q={quality} />
        : <span className="text-[10px] text-stone-400">—</span>,
      <div className="flex items-center justify-end gap-0.5" key="act">
        {row.status === "failed" && (
          <ActionBtn
            onClick={() => onRetrySchedule(row)}
            icon={<RotateCcw className="w-3 h-3" />}
            label="Retry"
            testId={`btn-retry-schedule-${r.id}`}
            disabled={retrySchedule.isPending}
          />
        )}
        {canCancelSchedule(r.status) && (
          <ActionBtn
            onClick={() => requestCancelSingle(r)}
            icon={<Ban className="w-3 h-3" />}
            label={t("driftsko:avbryt")}
            testId={`btn-cancel-schedule-${r.id}`}
            disabled={cancelSchedule.isPending || cancelScheduleBulk.isPending}
            intent="danger"
          />
        )}
        <ActionBtn
          onClick={() => setOpenSchedule(r)}
          icon={<ExternalLink className="w-3 h-3" />}
          label="Detaljer"
          testId={`btn-detail-schedule-${r.id}`}
        />
      </div>,
    ];
  }

  function renderSyncRow(row: SyncDriftRow): ReactNode[] {
    const Icon = row.icon;
    const isFailed = row.status === "failed";
    return [
      <div className="flex items-start gap-2" key="t">
        <div className="w-7 h-7 bg-stone-100 flex items-center justify-center flex-shrink-0">
          <Icon className="w-3.5 h-3.5 text-stone-700" strokeWidth={1.5} />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[11px] text-stone-900 font-medium leading-tight">{row.name}</span>
          <span className="text-[10px] text-stone-500 leading-tight">{row.kind}</span>
        </div>
      </div>,
      <DriftStatusChip status={row.status} />,
      <span className="text-[11px] text-stone-700">{row.lastCheck}</span>,
      <div className="flex flex-col" key="i">
        <span className="text-[11px] text-stone-700">{row.items}</span>
        {row.detail && (
          <span className={`text-[10px] leading-tight mt-0.5 ${isFailed ? "text-red-700" : "text-stone-500"}`}>
            {row.detail}
          </span>
        )}
      </div>,
      <div className="flex items-center justify-end gap-0.5" key="act">
        {!row.isWoo && (
          <ActionBtn
            onClick={() => onCheckSourceNow(row)}
            icon={
              healthCheckRunning === row.id
                ? <RefreshCw className="w-3 h-3 animate-spin" />
                : <Play className="w-3 h-3" />
            }
            label={healthCheckRunning === row.id ? t("driftsko:kjoerer2") : t("driftsko:kjoerSjekkNaa")}
            testId={`btn-check-source-${row.raw.sourceId}`}
            disabled={healthCheckRunning === row.id}
          />
        )}
        {row.isWoo && (
          <ActionBtn
            onClick={() => wooQ.refetch()}
            icon={<RefreshCw className="w-3 h-3" />}
            label="Oppdater status"
            testId={`btn-refresh-woo`}
            disabled={wooQ.isFetching}
          />
        )}
      </div>,
    ];
  }

  // ---------- header actions ----------
  const headerActions = (
    <div className="flex items-center gap-2">
      {/* Live-status-pille (passiv indikator). Polling er selv-gating på den
          enkelte hooken (render/schedule/woo refetches hvert 5. sek mens de
          har aktive jobber, helsesjekker hvert 60. sek mens minst én er
          aktiv). Når køen er tom stopper alt — i tråd med Task #429-kravet. */}
      <div
        className="flex items-center gap-1.5 px-2.5 py-1.5 bg-stone-50 border border-stone-200"
        title={t("driftsko:aktiveVideoInnholdsOgSynk")}
        data-testid="status-live"
      >
        <span className={`w-1.5 h-1.5 rounded-full ${hasActive ? "bg-green-500 animate-pulse" : "bg-stone-400"}`} />
        <span className="text-[10px] text-stone-700">
          {hasActive ? "Live — aktive jobber" : "Ingen aktive jobber"}
        </span>
        {totalFailed > 0 && (
          <span
            className="text-[10px] text-red-700 font-medium"
            data-testid="text-total-failed"
            title={t("driftsko:totaltTotalfailedFeiletPaaTvers", { totalFailed: totalFailed })}
          >
            · {totalFailed} feilet
          </span>
        )}
        <span className="text-[10px] text-stone-400">· sist {lastRefreshLabel}</span>
      </div>
      <button
        type="button"
        className="px-2.5 py-1.5 border border-stone-200 hover:bg-stone-50 inline-flex items-center gap-1.5 text-[11px] text-stone-700"
        onClick={refreshAll}
        data-testid="button-refresh-now"
      >
        <RefreshCw className="w-3 h-3" /> {t("driftsko:oppdaterNaa")}
      </button>
    </div>
  );

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", t("driftsko:driftskoe")]}
      pageTitle={t("driftsko:driftskoe")}
      pageSubtitle={t("driftsko:alleBakgrunnsJobberPaaEtt")}
      nav={matrixcoreNav("driftsko")}
      accent={accent}
      headerActions={headerActions}
    >
      <div className="space-y-3" data-testid="page-matrixcore-driftsko">
        {/* SUMMARY STRIP */}
        <div className="grid grid-cols-4 gap-3">
          <div className="bg-stone-900 text-stone-100 px-3 py-2.5 flex items-center justify-between" data-testid="kpi-active">
            <div>
              <div className="text-[9px] uppercase tracking-wider" style={{ color: GOLD }}>{t("driftsko:aktiveNaa")}</div>
              <div className="text-lg font-semibold tabular-nums">{totalActive}</div>
            </div>
            <Sparkles className="w-4 h-4" style={{ color: GOLD }} />
          </div>
          <div className="bg-white border border-stone-200 px-3 py-2.5 flex items-center justify-between" data-testid="kpi-video">
            <div>
              <div className="text-[9px] uppercase tracking-wider text-stone-500">Video-render</div>
              <div className="text-lg font-semibold tabular-nums text-stone-900">
                {counts.video.active}
                <span className="text-[10px] text-stone-400 ml-1 font-normal">/ {counts.video.total}</span>
              </div>
            </div>
            <Film className="w-4 h-4 text-stone-500" strokeWidth={1.5} />
          </div>
          <div className="bg-white border border-stone-200 px-3 py-2.5 flex items-center justify-between" data-testid="kpi-schedule">
            <div>
              <div className="text-[9px] uppercase tracking-wider text-stone-500">{t("driftsko:innholdRapporter")}</div>
              <div className="text-lg font-semibold tabular-nums text-stone-900">
                {counts.schedule.active}
                <span className="text-[10px] text-stone-400 ml-1 font-normal">/ {counts.schedule.total}</span>
              </div>
            </div>
            <ListChecks className="w-4 h-4 text-stone-500" strokeWidth={1.5} />
          </div>
          <div className="bg-white border border-stone-200 px-3 py-2.5 flex items-center justify-between" data-testid="kpi-sync">
            <div>
              <div className="text-[9px] uppercase tracking-wider text-stone-500">Synk & integrasjoner</div>
              <div className="text-lg font-semibold tabular-nums text-stone-900">
                {counts.sync.active}
                <span className="text-[10px] text-stone-400 ml-1 font-normal">/ {counts.sync.total}</span>
              </div>
            </div>
            <Plug className="w-4 h-4 text-stone-500" strokeWidth={1.5} />
          </div>
        </div>

        {/* Task #890 — Status-widget for consent-duplikat-vakten (Task #593).
            Vakten kjører bare én gang i timen, så uten en synlig status må
            operatøren grave i loggene for å bekrefte at sjekken lever.
            Widgeten viser sist-kjørt + current-count og lar drift kjøre
            skannen manuelt hvis de vil bekrefte status nå. */}
        <ConsentDuplicateGuardWidget />

        {/* TABS */}
        <div className="flex items-end justify-between border-b border-stone-200">
          <div className="flex">
            {([
              { id: "video"    as TabId, label: "Video",                 icon: Film,       count: counts.video },
              { id: "schedule" as TabId, label: t("driftsko:innholdRapporter"),   icon: ListChecks, count: counts.schedule },
              { id: "sync"     as TabId, label: "Synk & integrasjoner", icon: Plug,       count: counts.sync },
            ]).map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => switchTab(t.id)}
                  className={`px-4 py-2.5 text-[12px] inline-flex items-center gap-2 border-b-2 -mb-px ${
                    active ? "border-stone-900 text-stone-900 font-semibold" : "border-transparent text-stone-500 hover:text-stone-900"
                  }`}
                  data-testid={`tab-driftko-${t.id}`}
                >
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{t.label}</span>
                  {t.count.active > 0 && (
                    <span
                      className="ml-1 text-[9px] px-1.5 py-0.5 bg-blue-100 text-blue-800 font-bold tabular-nums"
                      data-testid={`tab-active-${t.id}`}
                    >
                      {t.count.active}
                    </span>
                  )}
                  {t.count.failed > 0 && (
                    <span
                      className="text-[9px] px-1.5 py-0.5 bg-red-100 text-red-800 font-bold tabular-nums"
                      title={ t("driftsko:tcountfailedFeilet", { tcountfailed: t.count.failed })}
                      data-testid={`tab-failed-${t.id}`}
                    >
                      {t.count.failed}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* FILTERS — Video-fanen viser StudioRenderKo som har sine egne filter,
            så vi skjuler Driftsko-filteret der for å unngå dobbelt UI. */}
        {tab !== "video" && (
          <div className="flex items-center gap-1" data-testid="filter-row">
            <Filter className="w-3 h-3 text-stone-500 mr-1" />
            {STATUS_FILTERS.map((f) => {
              const active = statusFilter === f.id;
              return (
                <button
                  type="button"
                  key={f.id}
                  onClick={() => setStatusFilter(f.id)}
                  className={`text-[11px] px-2.5 py-1 border ${
                    active ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-700 border-stone-200 hover:bg-stone-50"
                  }`}
                  data-testid={`filter-status-${f.id}`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )}

        {/* CONTEXTUAL ALERTS */}
        {tab === "sync" && counts.sync.failed > 0 && (
          <div
            className="border border-red-200 bg-red-50 px-3 py-2 flex items-center gap-2 text-[11px] text-red-800"
            data-testid="alert-sync-failed"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
            <span>
              <strong>{counts.sync.failed} {t("driftsko:integrasjonerErIKritiskStatus")}</strong> — {t("driftsko:sjekKoblingerOgKjoer")}
            </span>
          </div>
        )}
        {tab === "schedule" && counts.schedule.failed > 0 && (
          <div
            className="border border-red-200 bg-red-50 px-3 py-2 flex items-center gap-2 text-[11px] text-red-800"
            data-testid="alert-schedule-failed"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
            <span>
              <strong>{counts.schedule.failed} {t("driftsko:kjoeringerFeilet")}</strong> — {t("driftsko:brukRetryForAALeggeDemIKoe")}
            </span>
          </div>
        )}
        {/* TABLES */}
        {tab === "video" && (
          <div data-testid="video-tab-content">
            {/* Gjenbruker StudioRenderKo (uten dens egen NerveShell) — samme
                hooks (useRenderJobs / useRenderQueue / useRetryRenderJob /
                useCancelRenderJob / useDeleteRenderJob) og samme UI som
                /admin/marked/studio-ko, slik at "én sannhet" gjelder. */}
            <StudioRenderKoContent showHeader={false} />
          </div>
        )}
        {tab === "schedule" && (
          <>
            {/* Bulk-toolbar (Task #438): viser kun når noen rader er valgt så
                den ikke tar plass i tom-tilstand. */}
            {selectedScheduleIds.size > 0 && (
              <div
                className="flex items-center justify-between border border-stone-300 bg-stone-900 text-stone-100 px-3 py-2"
                data-testid="bulk-toolbar-schedule"
              >
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="font-semibold tabular-nums" data-testid="text-bulk-count">
                    {selectedScheduleIds.size}
                  </span>
                  <span>{t("driftsko:kjoeringErValgt")}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedScheduleIds(new Set())}
                    className="text-[11px] px-2.5 py-1 border border-stone-700 hover:bg-stone-800 text-stone-200"
                    data-testid="btn-bulk-clear"
                    disabled={cancelScheduleBulk.isPending}
                  >
                    Nullstill
                  </button>
                  <button
                    type="button"
                    onClick={requestCancelBulk}
                    className="text-[11px] px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                    data-testid="btn-bulk-cancel"
                    disabled={cancelScheduleBulk.isPending}
                  >
                    <Ban className="w-3 h-3" />
                    {cancelScheduleBulk.isPending ? t("driftsko:avbryter") : t("driftsko:avbrytValgte")}
                  </button>
                </div>
              </div>
            )}
            <DriftsKoTabell
              kind="schedule"
              rows={scheduleRows}
              columns={SCHEDULE_COLUMNS}
              statusFilter={statusFilter}
              render={renderScheduleRow}
              emptyHint={
                scheduleQ.isLoading
                  ? t("driftsko:lasterKjoeringer")
                  : scheduleQ.isError
                    ? t("driftsko:klarteIkkeHenteKjoeringer")
                    : t("driftsko:ingenKjoeringerMatcherFilteret")
              }
              apiPath="/api/admin/schedule-runs"
              selection={scheduleSelection}
            />
          </>
        )}
        {tab === "sync" && (
          <DriftsKoTabell
            kind="sync"
            rows={syncRows}
            columns={SYNC_COLUMNS}
            statusFilter={statusFilter}
            render={renderSyncRow}
            emptyHint={
              sourcesQ.isLoading
                ? "Laster kilder…"
                : sourcesQ.isError
                  ? "Klarte ikke hente kilde-helse."
                  : "Ingen kilder matcher filteret."
            }
            apiPath="/api/admin/sources/health-summary"
          />
        )}

        {/* FOOTER NOTE */}
        <div className="flex items-center justify-between text-[10px] text-stone-500 pt-1">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <Zap className="w-3 h-3" /> {t("driftsko:aktiveJobberRefetchesHvert5Sek")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3 h-3 text-green-600" /> Live data fra{" "}
              <span className="font-mono">video_render_jobs</span>,{" "}
              <span className="font-mono">schedule_runs</span> og{" "}
              <span className="font-mono">source_health_checks</span>
            </span>
          </div>
        </div>
      </div>

      {/* SCHEDULE-RUN DETAIL DRAWER */}
      {openSchedule && (
        <ScheduleDetailDrawer
          run={openSchedule}
          onClose={() => setOpenSchedule(null)}
          onRetry={() => {
            retrySchedule.mutate(
              { id: openSchedule.id },
              {
                onSuccess: () => {
                  toast({ title: t("driftsko:kjoeringLagtIKoePaa"), description: shortId(openSchedule.id) });
                  setOpenSchedule(null);
                },
                onError: (err) => toast({ title: "Retry feilet", description: err.message, variant: "destructive" }),
              },
            );
          }}
          retrying={retrySchedule.isPending}
          onCancel={() => requestCancelSingle(openSchedule)}
          cancelling={cancelSchedule.isPending}
          canCancel={canCancelSchedule(openSchedule.status)}
        />
      )}

      {/* AVBRYT-KONFIRMASJON (Task #438) — felles dialog for både enkel og bulk */}
      <AlertDialog
        open={cancelConfirm != null}
        onOpenChange={(v) => {
          if (!v && !cancelSchedule.isPending && !cancelScheduleBulk.isPending) {
            setCancelConfirm(null);
          }
        }}
      >
        <AlertDialogContent data-testid="modal-cancel-schedule">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cancelConfirm?.kind === "bulk"
                ? t("driftsko:avbrytCancelconfirmidslengKjoeringEr", { cancelConfirmidsleng: cancelConfirm.ids.length })
                : t("driftsko:avbrytKjoering")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {cancelConfirm?.kind === "bulk" ? (
                <>
                  {t("driftsko:duErIFerdMedAAAvbryte")} <strong>{cancelConfirm.ids.length}</strong> {t("driftsko:kjoeringer")}.
                  {t("driftsko:kjoeringerSomAlleredeErFullfoert")}
                  kan ikke angres.
                </>
              ) : cancelConfirm?.kind === "single" ? (
                <>
                  {t("driftsko:avbryterKjoeringen")} <span className="font-mono">{shortId(cancelConfirm.row.id)}</span>
                  {cancelConfirm.row.articleTitle ? ` (${cancelConfirm.row.articleTitle})` : ""}.
                  Denne handlingen kan ikke angres.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="btn-cancel-confirm-no">Behold</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // Forhindrer at AlertDialog auto-lukkes før mutation er ferdig —
                // executeCancelConfirm setter cancelConfirm=null i onSettled.
                e.preventDefault();
                executeCancelConfirm();
              }}
              disabled={cancelSchedule.isPending || cancelScheduleBulk.isPending}
              className="bg-red-600 hover:bg-red-500 text-white"
              data-testid="btn-cancel-confirm-yes"
            >
              {cancelSchedule.isPending || cancelScheduleBulk.isPending
                ? "Avbryter…"
                : t("driftsko:jaAvbryt")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </NerveShell>
  );
}

// ---------- detail drawer ----------
function ScheduleDetailDrawer({
  run,
  onClose,
  onRetry,
  retrying,
  onCancel,
  cancelling,
  canCancel,
}: {
  run: ScheduleRunRow;
  onClose: () => void;
  onRetry: () => void;
  retrying: boolean;
  onCancel: () => void;
  cancelling: boolean;
  canCancel: boolean;
}) {
  const k = SCHEDULE_KIND_META[detectScheduleKind(run)];
  const Icon = k.icon;
  const cost = run.costActualNok ?? run.costEstimatedNok;
  const [, navigate] = useLocation();
  // Task #436 — siste ~10 søsken-kjøringer for samme planlagte jobb.
  const historyQ = useScheduleRunHistory(run.id);
  const outputUrl = run.status === "completed" ? scheduleOutputUrl(run) : null;
  const handleOpenOutput = (url: string) => {
    if (/^https?:\/\//i.test(url)) {
      window.open(url, "_blank", "noopener,noreferrer");
    } else {
      navigate(url);
      onClose();
    }
  };
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      data-testid="drawer-schedule-detail"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/30" />
      <div
        className="relative bg-white w-full max-w-md h-full shadow-2xl overflow-y-auto border-l border-stone-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 ${k.color} text-[9px] font-medium uppercase tracking-wider`}>
              <Icon className="w-2.5 h-2.5" /> {k.label}
            </span>
            <h2 className="text-[14px] font-semibold text-stone-900">{t("driftsko:kjoering")}</h2>
          </div>
          <div className="flex items-center gap-2">
            {outputUrl && (
              <button
                type="button"
                onClick={() => handleOpenOutput(outputUrl)}
                className="text-[11px] px-2 py-1 bg-stone-900 text-white hover:bg-stone-800 inline-flex items-center gap-1.5"
                data-testid="btn-drawer-open-output"
              >
                <ExternalLink className="w-3 h-3" /> {t("driftsko:aapneResultat")}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="text-stone-500 hover:text-stone-900"
              data-testid="btn-close-drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="px-5 py-4 space-y-4 text-[12px] text-stone-800">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Tittel</div>
            <div className="font-medium">{scheduleTitle(run)}</div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Status</div>
              <DriftStatusChip status={scheduleStatusToDrift(run.status)} />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Mode</div>
              <div className="font-mono text-[11px]">{run.mode ?? "—"}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Startet</div>
              <div>{formatRelative(run.startedAt)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Varighet</div>
              <div>{formatDuration(run.startedAt, run.completedAt)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Kostnad</div>
              <div>{formatNok(cost)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Kvalitet</div>
              <div>
                {run.qualityAvg != null ? <DriftQualityBar q={run.qualityAvg} /> : "—"}
              </div>
            </div>
          </div>
          {run.errorMessage && (
            <div className="border border-red-200 bg-red-50 p-3" data-testid="drawer-error">
              <div className="text-[10px] uppercase tracking-wider text-red-700 mb-1">Feilmelding</div>
              <div className="text-[11px] text-red-800 whitespace-pre-wrap break-words">{run.errorMessage}</div>
            </div>
          )}
          {run.articleSlug && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Artikkel</div>
              <div className="font-mono text-[11px]">/{run.articleSlug}</div>
            </div>
          )}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">ID</div>
            <div className="font-mono text-[11px] text-stone-600 break-all">{run.id}</div>
          </div>

          {/* Task #436 — Historikk for samme planlagte jobb */}
          <ScheduleRunHistorySection
            loading={historyQ.isLoading}
            error={historyQ.error?.message ?? null}
            items={historyQ.data?.items ?? []}
            onOpenOutput={handleOpenOutput}
          />
        </div>
        <div className="px-5 py-4 border-t border-stone-200 flex items-center gap-2">
          {run.status === "failed" && (
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              className="text-[11px] px-3 py-1.5 bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-50 inline-flex items-center gap-1.5"
              data-testid="btn-drawer-retry"
            >
              <RotateCcw className="w-3 h-3" /> {retrying ? "Sender…" : t("driftsko:proevPaaNytt")}
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={cancelling}
              className="text-[11px] px-3 py-1.5 bg-red-600 text-white hover:bg-red-500 disabled:opacity-50 inline-flex items-center gap-1.5"
              data-testid="btn-drawer-cancel"
            >
              <Ban className="w-3 h-3" /> {cancelling ? "Avbryter…" : t("driftsko:avbrytKjoering2")}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] px-3 py-1.5 border border-stone-200 hover:bg-stone-50"
          >
            Lukk
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- detail drawer: history section ----------
// Task #436 — viser de siste søsken-kjøringene for samme planlagte jobb,
// med status, varighet og lenke til output (artikkel/rapport/sms-utsending).
function ScheduleRunHistorySection({
  loading,
  error,
  items,
  onOpenOutput,
}: {
  loading: boolean;
  error: string | null;
  items: ScheduleRunHistoryRow[];
  onOpenOutput: (url: string) => void;
}) {
  return (
    <div data-testid="section-schedule-history">
      <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-2">
        {t("driftsko:historikkSisteKjoeringer")}
      </div>
      {loading && (
        <div className="text-[11px] text-stone-500" data-testid="status-history-loading">
          Henter historikk…
        </div>
      )}
      {!loading && error && (
        <div
          className="text-[11px] text-red-700 border border-red-200 bg-red-50 px-2 py-1.5"
          data-testid="status-history-error"
        >
          {error}
        </div>
      )}
      {!loading && !error && items.length === 0 && (
        <AdminEmptyState />
      )}
      {!loading && !error && items.length > 0 && (
        <ul className="divide-y divide-stone-100 border border-stone-200">
          {items.map((row) => {
            const url = row.status === "completed" ? scheduleOutputUrl(row) : null;
            return (
              <li
                key={row.id}
                className="px-2.5 py-2 flex items-center justify-between gap-2"
                data-testid={`row-history-${row.id}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <DriftStatusChip status={scheduleStatusToDrift(row.status)} />
                    <span
                      className="text-[11px] text-stone-600"
                      data-testid={`text-history-duration-${row.id}`}
                    >
                      {formatDuration(row.startedAt, row.completedAt)}
                    </span>
                  </div>
                  <div className="text-[10px] text-stone-500 mt-0.5">
                    {formatRelative(row.startedAt)}
                  </div>
                  {row.errorMessage && (
                    <div
                      className="text-[10px] text-red-700 mt-1 line-clamp-2"
                      title={row.errorMessage}
                    >
                      {row.errorMessage}
                    </div>
                  )}
                </div>
                {url ? (
                  <button
                    type="button"
                    onClick={() => onOpenOutput(url)}
                    className="text-[10px] px-2 py-1 border border-stone-200 hover:bg-stone-100 inline-flex items-center gap-1 shrink-0"
                    data-testid={`btn-history-open-${row.id}`}
                  >
                    <ExternalLink className="w-3 h-3" /> {t("driftsko:aapne")}
                  </button>
                ) : (
                  <span
                    className="text-[10px] text-stone-400 shrink-0"
                    data-testid={`text-history-no-output-${row.id}`}
                  >
                    —
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Task #890 — Status-widget for consent-duplikat-vakten (Task #593).
// Vakten kjører i bakgrunnen hver time fra `processDriftskoAlerts` og
// dispatcher varsel hvis to is_current=true-rader finnes for samme
// identitet. Status (sist kjørt + current-count) er persistert via
// `system_settings.consent_duplicate_guard_status` og hentes herfra
// slik at operatøren ser at vakten lever uten å lese loggene.
interface ConsentDuplicateGuardStatusDto {
  lastRunAt: string | null;
  totalGroups: number;
  totalExtraRows: number;
  sampledGroups: number;
  triggered: boolean;
  forced: boolean;
  intervalMs: number;
  nextDueAt: string | null;
}

function ConsentDuplicateGuardWidget() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const QUERY_KEY = ["/api/admin/driftsko-alerts/consent-duplicate-status"] as const;
  const statusQ = useQuery<{ status: ConsentDuplicateGuardStatusDto }>({
    queryKey: QUERY_KEY,
    queryFn: () =>
      fetchJson<{ status: ConsentDuplicateGuardStatusDto }>(
        "/api/admin/driftsko-alerts/consent-duplicate-status",
      ),
    // Vakten kjører max én gang i timen, så det er ikke nødvendig med
    // aggressiv polling. 5 min holder for å fange opp en ny kjøring.
    refetchInterval: 5 * 60_000,
  });
  const runMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/driftsko-alerts/run", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QUERY_KEY });
      toast({ title: "Skann startet", description: t("driftsko:consentDuplikatVaktenKjoerteNaa") });
    },
    onError: (err: unknown) => {
      toast({
        title: t("driftsko:klarteIkkeKjoereSkann"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const status = statusQ.data?.status;
  const lastRunLabel = status?.lastRunAt ? formatRelative(status.lastRunAt) : t("driftsko:aldriKjoert");
  const totalGroups = status?.totalGroups ?? 0;
  const totalExtraRows = status?.totalExtraRows ?? 0;
  const isHealthy = !!status?.lastRunAt && totalGroups === 0;
  const isUnknown = !status?.lastRunAt;
  const dotCls = isUnknown
    ? "bg-stone-400"
    : isHealthy
      ? "bg-green-500"
      : "bg-red-500";
  const stateLabel = isUnknown ? "Ukjent" : isHealthy ? t("driftsko:groenn") : "Brudd oppdaget";
  const stateCls = isUnknown
    ? "text-stone-600"
    : isHealthy
      ? "text-green-700"
      : "text-red-700";
  const nextDueLabel = status?.nextDueAt ? formatRelative(status.nextDueAt) : "—";

  return (
    <div
      className="border border-stone-200 bg-white px-3 py-2.5 flex items-center justify-between gap-3"
      data-testid="widget-consent-duplicate-guard"
    >
      <div className="flex items-center gap-3 min-w-0">
        <ShieldCheck className="w-4 h-4 text-stone-500 shrink-0" strokeWidth={1.5} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="text-[11px] font-semibold text-stone-900">Consent-duplikat-vakt</div>
            <span className={`inline-flex items-center gap-1 text-[10px] ${stateCls}`} data-testid="status-consent-guard">
              <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
              {stateLabel}
            </span>
          </div>
          <div className="text-[10px] text-stone-500 mt-0.5 truncate">
            {t("driftsko:sistKjoert")} <span data-testid="text-consent-guard-last-run">{lastRunLabel}</span>
            <span className="mx-1.5 text-stone-300">·</span>
            Neste planlagt: {nextDueLabel}
            <span className="mx-1.5 text-stone-300">·</span>
            {t("driftsko:sjekkenKjoeresHverTime")}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <div className="text-right">
          <div className="text-[9px] uppercase tracking-wider text-stone-500">Grupper m/&gt;1 current</div>
          <div className="text-sm font-semibold tabular-nums text-stone-900" data-testid="text-consent-guard-groups">
            {totalGroups}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[9px] uppercase tracking-wider text-stone-500">Ekstra rader</div>
          <div className="text-sm font-semibold tabular-nums text-stone-900" data-testid="text-consent-guard-extra">
            {totalExtraRows}
          </div>
        </div>
        <button
          type="button"
          onClick={() => runMut.mutate()}
          disabled={runMut.isPending}
          className="px-2.5 py-1.5 border border-stone-200 hover:bg-stone-50 inline-flex items-center gap-1.5 text-[11px] text-stone-700 disabled:opacity-50"
          data-testid="button-run-consent-guard"
        >
          {runMut.isPending ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : (
            <Play className="w-3 h-3" />
          )}
          {runMut.isPending ? t("driftsko:kjoerer2") : t("driftsko:kjoerSkannNaa")}
        </button>
      </div>
    </div>
  );
}
