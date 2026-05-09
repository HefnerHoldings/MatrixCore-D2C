import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { SakDetaljDrawerOverlay, SakRecord } from "./SakDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import {
  useSupportThreads, useCommunicationLogStats, useSupportInboxKpi, fetchJson, formatRelative,
  useAdminUsers,
  useBulkAssignSupportThreads,
  useBulkPrioritySupportThreads,
  useBulkCloseSupportThreads,
  useBulkMacroSupportThreads,
  bulkExportSupportThreadsCsv,
  type SupportThreadRow,
} from "@/hooks/useAdminApi";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { InboxAltContent } from "./InboxAlt";

interface InboxMacroRow {
  id: string;
  title: string;
  body: string;
  category: string | null;
  channels: string[] | null;
  usageCount: number;
}

interface InboxSlaItem {
  logId: string;
  type: string;
  sla: null | {
    category: string;
    firstResponseMinutes: number;
    resolutionMinutes: number;
    ageMinutes: number;
    firstResponseRemainingMinutes: number;
    resolutionRemainingMinutes: number;
    firstResponseBreached: boolean;
    resolutionBreached: boolean;
    escalateOnBreach: boolean;
  };
}

function formatSlaMinutes(min: number): string {
  const abs = Math.abs(min);
  if (abs < 60) return `${abs} min`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `${h}t` : `${h}t ${m}m`;
}

function SlaPill({ sla }: { sla: NonNullable<InboxSlaItem["sla"]> }) {
  const { t } = useTranslation();
  let tone: "crit" | "warn" | "info" | "neutral" = "neutral";
  let label = "";
  let testIdSuffix = "ok";
  if (sla.resolutionBreached) {
    tone = "crit";
    label = t("customers.serviceInbox.slaResolutionBreach", { time: formatSlaMinutes(-sla.resolutionRemainingMinutes) });
    testIdSuffix = "resolution-breach";
  } else if (sla.firstResponseBreached) {
    tone = "crit";
    label = t("customers.serviceInbox.slaFirstResponseBreach", { time: formatSlaMinutes(-sla.firstResponseRemainingMinutes) });
    testIdSuffix = "first-breach";
  } else {
    const remaining = Math.min(sla.firstResponseRemainingMinutes, sla.resolutionRemainingMinutes);
    const total = Math.min(sla.firstResponseMinutes, sla.resolutionMinutes);
    const ratio = remaining / total;
    if (ratio < 0.25) tone = "warn";
    else tone = "info";
    label = t("customers.serviceInbox.slaRemaining", { time: formatSlaMinutes(remaining) });
    testIdSuffix = "ok";
  }
  return (
    <span data-testid={`sla-pill-${sla.category}-${testIdSuffix}`}>
      <StatusPill tone={tone}>{label}</StatusPill>
    </span>
  );
}

const accent = ACCENTS.blue;
const nav = nettbutikkNav("innboks");

const DISCLAIMER_KEY = "innboks-p1";

function DisclaimerBanner() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const dismissedQ = useQuery<{ dismissed: Record<string, unknown> }>({
    queryKey: ["/api/admin/support/disclaimer-dismissed"],
    queryFn: () => fetchJson("/api/admin/support/disclaimer-dismissed"),
    staleTime: 60_000,
  });
  const dismissMut = useMutation({
    mutationFn: () => fetchJson("/api/admin/support/disclaimer-dismiss", {
      method: "POST",
      body: JSON.stringify({ key: DISCLAIMER_KEY, dismissed: true }),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/support/disclaimer-dismissed"] }),
  });
  const isDismissed = !!dismissedQ.data?.dismissed?.[DISCLAIMER_KEY];
  if (dismissedQ.isLoading || isDismissed) return null;
  return (
    <div data-testid="state-disclaimer-innboks" className="flex items-start justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
      <span>{t("customers.serviceInbox.disclaimer")}</span>
      <button
        type="button"
        onClick={() => dismissMut.mutate()}
        disabled={dismissMut.isPending}
        className="text-xs underline hover:no-underline disabled:opacity-50"
        data-testid="btn-dismiss-disclaimer-innboks"
      >
        {t("customers.serviceInbox.disclaimerDismiss")}
      </button>
    </div>
  );
}

type Channel = "Chat" | "E-post" | "Instagram" | "Facebook" | "Telefon" | "SMS" | "WhatsApp";
type Priority = "Høy" | "Middels" | "Lav";

const channelIcon: Record<Channel, string> = {
  "Chat":      "◐",
  "E-post":    "✉",
  "Instagram": "◉",
  "Facebook":  "◈",
  "Telefon":   "◔",
  "SMS":       "◇",
  "WhatsApp":  "◐",
};

function mapChannel(raw: string): Channel {
  const k = raw.toLowerCase();
  if (k.includes("email") || k.includes("post")) return "E-post";
  if (k.includes("sms")) return "SMS";
  if (k.includes("whats")) return "WhatsApp";
  if (k.includes("chat")) return "Chat";
  if (k.includes("instagram")) return "Instagram";
  if (k.includes("facebook")) return "Facebook";
  if (k.includes("phone") || k.includes("telefon")) return "Telefon";
  return "E-post";
}

function priorityFromThread(t: SupportThreadRow): Priority {
  if (t.priority === "urgent" || t.priority === "high") return "Høy";
  if (t.priority === "low") return "Lav";
  if (t.slaCategory === "frakt" || t.slaCategory === "refusjon") return "Middels";
  return "Lav";
}

const tagChip: Record<string, string> = {
  "frakt":     "bg-amber-50 text-amber-700",
  "refusjon":  "bg-rose-50 text-rose-700",
  "faktura":   "bg-cyan-50 text-cyan-700",
  "default":   "bg-slate-100 text-slate-600",
};

const prioTone: Record<Priority, "crit" | "warn" | "info" | "neutral"> = {
  "Høy":     "crit",
  "Middels": "warn",
  "Lav":     "info",
};

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function threadInitials(t: SupportThreadRow): string {
  const n = (t.customerName || "").trim();
  if (n) {
    const parts = n.split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "??";
  }
  return (t.customerEmail || t.customerPhone || "??").slice(0, 2).toUpperCase();
}

function threadToSak(t: SupportThreadRow): SakRecord {
  const ventet = t.lastCustomerMessageAt ?? t.lastAgentMessageAt ?? t.createdAt;
  return {
    id: t.id,
    navn: t.customerName || t.customerEmail || t.customerPhone || "—",
    initialer: threadInitials(t),
    kanal: mapChannel(t.channel) as SakRecord["kanal"],
    preview: t.subject || `[${t.slaCategory}]`,
    tag: t.slaCategory,
    ventet: formatRelative(ventet),
    prioritet: priorityFromThread(t),
    tildelt: t.assignedTo || "—",
  };
}

const STATUS_FILTER_VALUES: { key: string; value: string | undefined }[] = [
  { key: "statusAll", value: undefined },
  { key: "statusNew", value: "new" },
  { key: "statusOpen", value: "open" },
  { key: "statusPending", value: "pending" },
  { key: "statusResolved", value: "resolved" },
];

const CATEGORY_VALUES = ["frakt", "refusjon", "faktura", "reklamasjon", "ordre", "default"] as const;
const PRIORITY_VALUES = ["urgent", "high", "normal", "low"] as const;

const categoryChip: Record<string, string> = {
  "frakt":       "bg-amber-50 text-amber-700",
  "refusjon":    "bg-rose-50 text-rose-700",
  "faktura":     "bg-cyan-50 text-cyan-700",
  "reklamasjon": "bg-orange-50 text-orange-700",
  "ordre":       "bg-indigo-50 text-indigo-700",
  "default":     "bg-slate-100 text-slate-600",
};

const priorityChip: Record<string, "crit" | "warn" | "info" | "neutral"> = {
  urgent: "crit",
  high:   "crit",
  normal: "info",
  low:    "neutral",
};

function isUnread(t: SupportThreadRow): boolean {
  if (t.status === "resolved" || t.status === "closed") return false;
  // Task #1915 — eksplisitt lest-markør (per innlogget agent) overstyrer
  // heuristikken: hvis agenten har sett tråden etter siste kundemelding
  // er den lest, selv om status fortsatt er "new" og det ikke er svart.
  const lastCustomer = t.lastCustomerMessageAt ? new Date(t.lastCustomerMessageAt).getTime() : 0;
  const readAt = t.readAt ? new Date(t.readAt).getTime() : 0;
  if (readAt > 0 && readAt >= lastCustomer) return false;
  if (t.status === "new") return true;
  if (!t.lastCustomerMessageAt) return false;
  if (!t.lastAgentMessageAt) return true;
  return lastCustomer > new Date(t.lastAgentMessageAt).getTime();
}

type TabKey = "saker" | "smart";

function readInitialTab(): TabKey {
  if (typeof window === "undefined") return "saker";
  const sp = new URLSearchParams(window.location.search);
  return sp.get("tab") === "smart" ? "smart" : "saker";
}

interface NySakDraft {
  channel: "email" | "sms";
  contactEmail: string;
  contactPhone: string;
  subject: string;
  body: string;
  slaCategory: string;
}

const EMPTY_NY_SAK: NySakDraft = {
  channel: "email", contactEmail: "", contactPhone: "", subject: "", body: "", slaCategory: "default",
};

function NySakModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [draft, setDraft] = useState<NySakDraft>(EMPTY_NY_SAK);
  const [error, setError] = useState<string | null>(null);
  const m = useMutation<{ ok: boolean; threadId: string }, Error, NySakDraft>({
    mutationFn: async (d) => {
      const res = await apiRequest("POST", "/api/admin/support/threads", {
        channel: d.channel,
        subject: d.subject,
        body: d.body,
        contactEmail: d.contactEmail || undefined,
        contactPhone: d.contactPhone || undefined,
        slaCategory: d.slaCategory || undefined,
      });
      return res.json();
    },
    onSuccess: (r) => onCreated(r.threadId),
    onError: (err) => setError(err.message),
  });
  const valid = draft.subject.trim() && draft.body.trim() && (draft.contactEmail.trim() || draft.contactPhone.trim());
  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-6" data-testid="modal-ny-sak">
      <div className="bg-white rounded-lg shadow-2xl w-full max-w-xl border border-slate-200">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <div className="text-base font-semibold">Ny sak</div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800">Lukk</button>
        </div>
        <div className="p-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">Kanal</span>
              <select value={draft.channel} onChange={(e) => setDraft({ ...draft, channel: e.target.value as "email" | "sms" })} className="w-full mt-1 text-sm border border-slate-200 rounded px-2 py-1.5" data-testid="select-ny-sak-kanal">
                <option value="email">E-post</option>
                <option value="sms">SMS</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">Kategori (SLA)</span>
              <input value={draft.slaCategory} onChange={(e) => setDraft({ ...draft, slaCategory: e.target.value })} placeholder="default, frakt, refusjon …" className="w-full mt-1 text-sm border border-slate-200 rounded px-2 py-1.5" data-testid="input-ny-sak-sla" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">E-post</span>
              <input type="email" value={draft.contactEmail} onChange={(e) => setDraft({ ...draft, contactEmail: e.target.value })} placeholder="kunde@email.no" className="w-full mt-1 text-sm border border-slate-200 rounded px-2 py-1.5" data-testid="input-ny-sak-epost" />
            </label>
            <label className="text-sm">
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">Telefon</span>
              <input value={draft.contactPhone} onChange={(e) => setDraft({ ...draft, contactPhone: e.target.value })} placeholder="+47 …" className="w-full mt-1 text-sm border border-slate-200 rounded px-2 py-1.5" data-testid="input-ny-sak-telefon" />
            </label>
          </div>
          <label className="text-sm block">
            <span className="text-[11px] tracking-wider text-slate-500 uppercase">Emne</span>
            <input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} className="w-full mt-1 text-sm border border-slate-200 rounded px-2 py-1.5" data-testid="input-ny-sak-emne" />
          </label>
          <label className="text-sm block">
            <span className="text-[11px] tracking-wider text-slate-500 uppercase">Første melding (kunde)</span>
            <textarea rows={5} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className="w-full mt-1 text-sm border border-slate-200 rounded px-2 py-1.5 resize-none" data-testid="textarea-ny-sak-melding" />
          </label>
          {error && <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1" data-testid="state-ny-sak-error">{error}</div>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50/60">
          <button onClick={onClose} className="text-sm text-slate-600 px-3 py-1.5 rounded hover:bg-slate-100">Avbryt</button>
          <button onClick={() => m.mutate(draft)} disabled={!valid || m.isPending} className="text-sm bg-slate-900 text-white px-3 py-1.5 rounded hover:bg-slate-800 disabled:opacity-50" data-testid="btn-ny-sak-opprett">{m.isPending ? "Oppretter …" : "Opprett sak"}</button>
        </div>
      </div>
    </div>
  );
}

function eksporterCsv(threads: SupportThreadRow[]): void {
  const headers = ["id", "status", "priority", "channel", "slaCategory", "customerName", "customerEmail", "customerPhone", "subject", "createdAt", "lastCustomerMessageAt", "lastAgentMessageAt", "assignedTo"];
  const rows = threads.map((t) => headers.map((h) => {
    const v = (t as unknown as Record<string, unknown>)[h];
    if (v == null) return "";
    const s = String(v).replace(/"/g, '""');
    return /[",\n]/.test(s) ? `"${s}"` : s;
  }).join(","));
  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `support-threads-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function KundeserviceInnboks() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const priorityLabel = (p: Priority): string =>
    p === "Høy" ? t("customers.serviceInbox.priorityHigh") :
    p === "Middels" ? t("customers.serviceInbox.priorityMedium") :
    t("customers.serviceInbox.priorityLow");
  const [tab, setTab] = useState<TabKey>(readInitialTab());
  const [showNySak, setShowNySak] = useState(false);
  // Hold ?tab i URL synkron med valgt tab — uten å pushe ny historikk.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (tab === "smart") sp.set("tab", "smart"); else sp.delete("tab");
    const next = `${window.location.pathname}${sp.toString() ? "?" + sp.toString() : ""}${window.location.hash}`;
    window.history.replaceState(null, "", next);
  }, [tab]);
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const [channelFilter, setChannelFilter] = useState<string | undefined>(undefined);
  const [categoryFilter, setCategoryFilter] = useState<string | undefined>(undefined);
  const [priorityFilter, setPriorityFilter] = useState<string | undefined>(undefined);
  const [searchInput, setSearchInput] = useState<string>("");
  const [searchFilter, setSearchFilter] = useState<string | undefined>(undefined);
  // Debounce 300ms så vi ikke spammer API per tastetrykk.
  useEffect(() => {
    const id = setTimeout(() => setSearchFilter(searchInput.trim() || undefined), 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  const threadsQ = useSupportThreads({ status: statusFilter, channel: channelFilter, slaCategory: categoryFilter, search: searchFilter, limit: 50 });
  const statsQ = useCommunicationLogStats();
  const kpiQ = useSupportInboxKpi(7);
  const slaStatusQ = useQuery<{ items: InboxSlaItem[]; configured: number }>({
    queryKey: ["/api/admin/inbox/sla-status"],
    queryFn: () => fetchJson("/api/admin/inbox/sla-status"),
    refetchInterval: 60_000,
  });

  const allThreads = threadsQ.data?.threads || [];
  // Priority-filter er klient-side: server støtter ikke priority-query
  // (kun status/channel/slaCategory/assignedTo). Holder filteret rent
  // visuelt så vi ikke trenger å utvide REST-kontrakten for P2.
  const threads = priorityFilter
    ? allThreads.filter((th) => (th.priority || "normal") === priorityFilter)
    : allThreads;
  const stats = statsQ.data;
  const unreadCount = useMemo(() => threads.filter(isUnread).length, [threads]);
  const slaByLogId = useMemo(() => {
    const m = new Map<string, InboxSlaItem>();
    for (const it of slaStatusQ.data?.items || []) m.set(it.logId, it);
    return m;
  }, [slaStatusQ.data]);

  const channelCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of threads) {
      const ch = t.channel.toLowerCase();
      counts.set(ch, (counts.get(ch) || 0) + 1);
    }
    return counts;
  }, [threads]);

  const failedThreads = useMemo(() => threads.filter((t) => t.status === "open" || t.status === "pending"), [threads]);

  // Task #1893 — bulk-utvalg + actions.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const visibleIds = useMemo(() => threads.slice(0, 30).map((th) => th.id), [threads]);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const someSelected = !allSelected && visibleIds.some((id) => selectedIds.has(id));
  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleAll = () => {
    setSelectedIds((prev) => {
      if (visibleIds.every((id) => prev.has(id))) {
        const next = new Set(prev);
        for (const id of visibleIds) next.delete(id);
        return next;
      }
      const next = new Set(prev);
      for (const id of visibleIds) next.add(id);
      return next;
    });
  };
  // Drop ids som ikke lenger er i lista når threads endres.
  useEffect(() => {
    setSelectedIds((prev) => {
      const visible = new Set(threads.map((t) => t.id));
      const next = new Set<string>();
      for (const id of prev) if (visible.has(id)) next.add(id);
      return next.size === prev.size ? prev : next;
    });
  }, [threads]);
  const selectedCount = selectedIds.size;
  const clearSelection = () => setSelectedIds(new Set());

  const usersQ = useAdminUsers();
  const macrosQ = useQuery<InboxMacroRow[]>({
    queryKey: ["/api/admin/inbox/macros"],
    queryFn: () => fetchJson("/api/admin/inbox/macros"),
    staleTime: 60_000,
  });
  const bulkAssignM = useBulkAssignSupportThreads();
  const bulkPriorityM = useBulkPrioritySupportThreads();
  const bulkCloseM = useBulkCloseSupportThreads();
  const bulkMacroM = useBulkMacroSupportThreads();
  const [bulkErr, setBulkErr] = useState<string | null>(null);
  const runBulk = async (fn: () => Promise<unknown>) => {
    setBulkErr(null);
    try { await fn(); clearSelection(); } catch (e) { setBulkErr((e as Error).message); }
  };

  const resolveSak = useCallback((id: string): SakRecord | null => {
    const th = threads.find((x) => x.id === id);
    return th ? threadToSak(th) : null;
  }, [threads]);
  const [valgtSak, setValgtSak] = useOverlayParam<SakRecord>("sak", resolveSak);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[t("customers.serviceInbox.crumbHub"), t("customers.serviceInbox.crumbInbox")]}
      pageTitle={t("customers.serviceInbox.pageTitle")}
      pageSubtitle={t("customers.serviceInbox.pageSubtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button
            type="button"
            onClick={() => eksporterCsv(threads)}
            disabled={threads.length === 0}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-eksporter"
          >
            {t("customers.serviceInbox.btnExport")}
          </button>
          <button
            type="button"
            onClick={() => setShowNySak(true)}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-ny-sak"
          >
            {t("customers.serviceInbox.btnNewCase")}
          </button>
        </>
      }
    >
      <DisclaimerBanner />

      <div className="flex items-center gap-1 border-b border-slate-200 -mt-2" data-testid="tabs-innboks">
        <button
          type="button"
          onClick={() => setTab("saker")}
          className={`text-[12px] font-medium px-3 py-2 border-b-2 -mb-px ${tab === "saker" ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}
          data-testid="tab-saker"
        >
          Saker
        </button>
        <button
          type="button"
          onClick={() => setTab("smart")}
          className={`text-[12px] font-medium px-3 py-2 border-b-2 -mb-px ${tab === "smart" ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}
          data-testid="tab-smart"
        >
          Smart innsikt
        </button>
      </div>

      {tab === "smart" ? (
        <InboxAltContent />
      ) : (
        <>
          <div>
            <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{t("customers.serviceInbox.logTitle")}</div>
            <div className="text-sm text-slate-500 mt-0.5">
              {stats ? t("customers.serviceInbox.statsLine", { sent: stats.totalSent, failed: stats.totalFailed, rate: stats.failureRate.toFixed(1), last24: stats.last24h }) : t("customers.serviceInbox.statsLoading")}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-4">
            <KpiCard
              accent={accent}
              label="Åpne saker"
              value={kpiQ.data ? String(kpiQ.data.open) : "—"}
              sub="status open + pending"
              delta={kpiQ.data ? `${kpiQ.data.resolvedInWindow} løst siste ${kpiQ.data.days}d` : "—"}
              deltaTone="up"
              icon="◐"
            />
            <KpiCard
              accent={accent}
              label="Første-respons (snitt)"
              value={kpiQ.data ? `${kpiQ.data.avgFirstResponseMinutes}m` : "—"}
              sub={`siste ${kpiQ.data?.days ?? 7} dager`}
              delta={kpiQ.data && kpiQ.data.avgFirstResponseMinutes > 60 ? "Over SLA" : "Innen SLA"}
              deltaTone={kpiQ.data && kpiQ.data.avgFirstResponseMinutes > 60 ? "down" : "up"}
              icon="⚡"
            />
            <KpiCard
              accent={accent}
              label="Løsnings-tid (snitt)"
              value={kpiQ.data ? `${Math.round(kpiQ.data.avgResolutionMinutes / 60)}t` : "—"}
              sub={`siste ${kpiQ.data?.days ?? 7} dager`}
              delta={kpiQ.data ? `${kpiQ.data.resolvedInWindow} saker` : "—"}
              deltaTone="neutral"
              icon="✓"
            />
            <KpiCard
              accent={accent}
              label="CSAT (snitt)"
              value={kpiQ.data && kpiQ.data.csat.total > 0 ? kpiQ.data.csat.average.toFixed(2) : "—"}
              sub={kpiQ.data ? `${kpiQ.data.csat.total} svar` : "—"}
              delta={kpiQ.data && kpiQ.data.csat.average >= 4 ? "Sterk" : kpiQ.data && kpiQ.data.csat.average >= 3 ? "OK" : "Sjekk"}
              deltaTone={kpiQ.data && kpiQ.data.csat.average >= 4 ? "up" : "neutral"}
              icon="★"
            />
          </div>

          <AiInsightRow
            items={[
              { tone: stats && stats.failureRate > 5 ? "kritisk" : "advarsel", label: t("customers.serviceInbox.ai.deliveryLabel"),
                text: stats ? t("customers.serviceInbox.ai.deliveryText", { failed: stats.totalFailed, rate: stats.failureRate.toFixed(1) }) : t("customers.serviceInbox.ai.deliveryFetching"),
                sub: statsQ.isError ? t("customers.serviceInbox.ai.deliveryError", { message: (statsQ.error as Error).message }) : t("customers.serviceInbox.ai.deliverySub"),
                onClick: goto("rapport"), testId: "ai-innboks-0" },
              { tone: "mulighet", label: t("customers.serviceInbox.ai.volumeLabel"),
                text: stats ? t("customers.serviceInbox.ai.volumeText", { count: stats.last7d }) : t("customers.serviceInbox.ai.volumeFetching"),
                sub: t("customers.serviceInbox.ai.volumeSub"),
                onClick: goto("rapport"), testId: "ai-innboks-1" },
              { tone: failedThreads.length > 0 ? "advarsel" : "advarsel", label: t("customers.serviceInbox.ai.casesLabel"),
                text: t("customers.serviceInbox.ai.casesText", { count: threads.length }),
                sub: t("customers.serviceInbox.ai.casesSub"),
                onClick: goto("kunder"), testId: "ai-innboks-2" },
            ]}
          />

          <div className="grid grid-cols-12 gap-4">
            <Card title={t("customers.serviceInbox.filterTitle")} subtitle={t("customers.serviceInbox.filterSubtitle")} className="col-span-3">
              <div className="space-y-5 text-sm">
                <div>
                  <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">{t("customers.serviceInbox.channelLabel")}</div>
                  <ul className="space-y-1">
                    <li>
                      <button
                        onClick={() => setChannelFilter(undefined)}
                        className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[12px] ${!channelFilter ? `${accent.soft} ${accent.text}` : "text-slate-600 hover:bg-slate-50"}`}
                        data-testid="filter-kanal-alle"
                      >
                        <span>{t("customers.serviceInbox.channelAll")}</span>
                        <span className="tabular-nums text-slate-400">{threads.length}</span>
                      </button>
                    </li>
                    {Array.from(channelCounts.entries()).map(([ch, n]) => (
                      <li key={ch}>
                        <button
                          onClick={() => setChannelFilter(ch)}
                          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[12px] ${channelFilter === ch ? `${accent.soft} ${accent.text}` : "text-slate-600 hover:bg-slate-50"}`}
                          data-testid={`filter-kanal-${ch}`}
                        >
                          <span className="capitalize">{ch}</span>
                          <span className="tabular-nums text-slate-400">{n}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">{t("customers.serviceInbox.searchLabel")}</div>
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder={t("customers.serviceInbox.searchPlaceholder")}
                    className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 focus:border-slate-400 focus:outline-none"
                    data-testid="input-soek-saker"
                  />
                </div>
                <div>
                  <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">{t("customers.serviceInbox.statusLabel")}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {STATUS_FILTER_VALUES.map((s) => (
                      <button
                        key={s.key}
                        onClick={() => setStatusFilter(s.value)}
                        className={`text-[11px] px-2 py-1 rounded-full border ${statusFilter === s.value ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                        data-testid={`filter-status-${s.key}`}
                      >
                        {t(`customers.serviceInbox.${s.key}`)}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">{t("customers.serviceInbox.categoryLabel")}</div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => setCategoryFilter(undefined)}
                      className={`text-[11px] px-2 py-1 rounded-full border ${!categoryFilter ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                      data-testid="filter-kategori-alle"
                    >
                      {t("customers.serviceInbox.categoryAll")}
                    </button>
                    {CATEGORY_VALUES.map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setCategoryFilter(cat)}
                        className={`text-[11px] px-2 py-1 rounded-full border ${categoryFilter === cat ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                        data-testid={`filter-kategori-${cat}`}
                      >
                        {t(`customers.serviceInbox.category.${cat}`)}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">{t("customers.serviceInbox.priorityLabel")}</div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => setPriorityFilter(undefined)}
                      className={`text-[11px] px-2 py-1 rounded-full border ${!priorityFilter ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                      data-testid="filter-prioritet-alle"
                    >
                      {t("customers.serviceInbox.priorityAll")}
                    </button>
                    {PRIORITY_VALUES.map((p) => (
                      <button
                        key={p}
                        onClick={() => setPriorityFilter(p)}
                        className={`text-[11px] px-2 py-1 rounded-full border ${priorityFilter === p ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                        data-testid={`filter-prioritet-${p}`}
                      >
                        {t(`customers.serviceInbox.priority.${p}`)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Card>

            <Card
              title={t("customers.serviceInbox.logListTitle")}
              subtitle={
                unreadCount > 0
                  ? `${t("customers.serviceInbox.logListSubtitle", { count: threads.length })} · ${t("customers.serviceInbox.unreadCounter", { count: unreadCount })}`
                  : t("customers.serviceInbox.logListSubtitle", { count: threads.length })
              }
              className="col-span-9"
            >
              {unreadCount > 0 && (
                <div data-testid="badge-unread-count" className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700">
                  <span aria-hidden>●</span>
                  <span>{t("customers.serviceInbox.unreadCounter", { count: unreadCount })}</span>
                </div>
              )}
              {threadsQ.isLoading && <StateNote testId="state-logs-loading">{t("customers.serviceInbox.logsLoading")}</StateNote>}
              {threadsQ.isError && <StateNote testId="state-logs-error" tone="warn">{t("customers.serviceInbox.logsErrorPrefix")} {(threadsQ.error as Error).message}</StateNote>}
              {threadsQ.isSuccess && threads.length === 0 && <StateNote testId="state-logs-empty">{t("customers.serviceInbox.logsEmpty")}</StateNote>}
              {threads.length > 0 && (
                <>
                  <div className="flex items-center gap-2 mb-2 px-1 text-[12px]">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      ref={(el) => { if (el) el.indeterminate = someSelected; }}
                      onChange={toggleAll}
                      data-testid="checkbox-velg-alle"
                      aria-label="Velg alle synlige saker"
                    />
                    <span className="text-slate-500" data-testid="text-bulk-count">
                      {selectedCount > 0 ? `${selectedCount} valgt` : `Velg saker for bulk-handlinger`}
                    </span>
                  </div>
                  {selectedCount > 0 && (
                    <div
                      className="mb-3 rounded-md border border-blue-200 bg-blue-50 p-2.5 flex flex-wrap items-center gap-2 text-[12px]"
                      data-testid="bar-bulk-actions"
                    >
                      <select
                        className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
                        defaultValue=""
                        onChange={(e) => {
                          const v = e.target.value;
                          e.currentTarget.value = "";
                          if (!v) return;
                          const userId = v === "__none__" ? null : v;
                          runBulk(() => bulkAssignM.mutateAsync({ ids: Array.from(selectedIds), userId }));
                        }}
                        disabled={bulkAssignM.isPending}
                        data-testid="select-bulk-tildel"
                      >
                        <option value="">Tildel til …</option>
                        <option value="__none__">— Fjern tildeling —</option>
                        {(usersQ.data ?? []).filter((u) => u.active).map((u) => (
                          <option key={u.id} value={u.id}>{u.displayName ?? u.username}</option>
                        ))}
                      </select>
                      <select
                        className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
                        defaultValue=""
                        onChange={(e) => {
                          const v = e.target.value as "low" | "normal" | "high" | "urgent" | "";
                          e.currentTarget.value = "";
                          if (!v) return;
                          runBulk(() => bulkPriorityM.mutateAsync({ ids: Array.from(selectedIds), priority: v }));
                        }}
                        disabled={bulkPriorityM.isPending}
                        data-testid="select-bulk-prioritet"
                      >
                        <option value="">Sett prioritet …</option>
                        <option value="low">Lav</option>
                        <option value="normal">Normal</option>
                        <option value="high">Høy</option>
                        <option value="urgent">Akutt</option>
                      </select>
                      <select
                        className="text-[12px] border border-slate-200 rounded-md px-2 py-1 bg-white"
                        defaultValue=""
                        onChange={(e) => {
                          const v = e.target.value;
                          e.currentTarget.value = "";
                          if (!v) return;
                          runBulk(() => bulkMacroM.mutateAsync({ ids: Array.from(selectedIds), macroId: v }));
                        }}
                        disabled={bulkMacroM.isPending}
                        data-testid="select-bulk-makro"
                      >
                        <option value="">Send makro …</option>
                        {(macrosQ.data ?? []).map((m) => (
                          <option key={m.id} value={m.id}>{m.title}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="text-[12px] border border-slate-300 rounded-md px-2 py-1 hover:bg-white disabled:opacity-50"
                        disabled={bulkCloseM.isPending}
                        onClick={() => {
                          if (!confirm(`Lukk ${selectedCount} sak${selectedCount === 1 ? "" : "er"}?`)) return;
                          runBulk(() => bulkCloseM.mutateAsync(Array.from(selectedIds)));
                        }}
                        data-testid="btn-bulk-lukk"
                      >
                        {bulkCloseM.isPending ? "Lukker…" : "Lukk valgte"}
                      </button>
                      <button
                        type="button"
                        className="text-[12px] border border-slate-300 rounded-md px-2 py-1 hover:bg-white"
                        onClick={() => runBulk(() => bulkExportSupportThreadsCsv(Array.from(selectedIds)))}
                        data-testid="btn-bulk-csv"
                      >
                        Last ned CSV
                      </button>
                      <button
                        type="button"
                        className="ml-auto text-[11px] text-slate-500 hover:underline"
                        onClick={clearSelection}
                        data-testid="btn-bulk-clear"
                      >
                        Avbryt
                      </button>
                    </div>
                  )}
                  {bulkErr && (
                    <div className="mb-2 text-[11px] text-rose-700" data-testid="text-bulk-error">{bulkErr}</div>
                  )}
                <ul className="divide-y divide-slate-100 -mx-1">
                  {threads.slice(0, 30).map((th) => {
                    const sak = threadToSak(th);
                    const tagCls = tagChip[th.slaCategory] || tagChip.default;
                    void tagCls;
                    const activate = () => setValgtSak(sak, th.id);
                    const isChecked = selectedIds.has(th.id);
                    const meta = (th.metadata ?? {}) as Record<string, unknown>;
                    const firstLogId = (meta.firstLogId as string | undefined) ?? null;
                    const slaMatch = firstLogId ? slaByLogId.get(firstLogId) : null;
                    const unread = isUnread(th);
                    const catCls = categoryChip[th.slaCategory] || categoryChip.default;
                    const aiPriority = (th.priority || "normal") as string;
                    const aiPriorityTone = priorityChip[aiPriority] ?? "neutral";
                    const statusKey = `status${th.status.charAt(0).toUpperCase()}${th.status.slice(1)}`;
                    const statusLabel = (() => {
                      const v = t(`customers.serviceInbox.${statusKey}`);
                      return v.startsWith("customers.serviceInbox.") ? th.status : v;
                    })();
                    return (
                      <li key={th.id} className="flex items-start gap-2 pl-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleId(th.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="mt-4 shrink-0"
                          data-testid={`checkbox-sak-${th.id}`}
                          aria-label={`Velg sak ${sak.navn}`}
                        />
                        <button
                          type="button"
                          onClick={activate}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } }}
                          className={`flex-1 text-left px-3 py-3 rounded-md flex items-start gap-3 hover:bg-slate-50 focus:outline-none focus:bg-slate-100 ${unread ? "bg-blue-50/40 border-l-2 border-blue-500" : ""}`}
                          aria-label={t("customers.serviceInbox.openMessageAria", { name: sak.navn })}
                          data-testid={`sak-${th.id}`}
                          data-unread={unread ? "1" : "0"}
                        >
                          <div className={`w-8 h-8 rounded-full ${accent.bg} text-white text-[11px] grid place-items-center font-semibold shrink-0 relative`}>
                            {sak.initialer}
                            {unread && (
                              <span
                                aria-hidden
                                className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-blue-500 border border-white"
                                data-testid={`dot-unread-${th.id}`}
                              />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-[13px] truncate ${unread ? "font-semibold text-slate-900" : "font-medium text-slate-800"}`}>{sak.navn}</span>
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${accent.soft} ${accent.text} inline-flex items-center gap-1`}
                                aria-label={sak.kanal}
                                data-testid={`badge-channel-${th.id}`}
                              >
                                <span aria-hidden>{channelIcon[sak.kanal as Channel] ?? "✉"}</span>
                                <span>{sak.kanal}</span>
                              </span>
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${catCls}`}
                                data-testid={`badge-kategori-${th.id}`}
                                title={t("customers.serviceInbox.categoryLabel")}
                              >
                                {t(`customers.serviceInbox.category.${th.slaCategory}`, th.slaCategory)}
                              </span>
                              <span
                                className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase"
                                data-testid={`badge-status-${th.id}`}
                              >
                                {statusLabel}
                              </span>
                              {unread && (
                                <span
                                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-600 text-white"
                                  data-testid={`badge-unread-${th.id}`}
                                >
                                  {t("customers.serviceInbox.unreadBadge")}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate">{sak.preview}</div>
                            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                              <span data-testid={`badge-prioritet-${th.id}`}>
                                <StatusPill tone={aiPriorityTone}>
                                  {t(`customers.serviceInbox.priority.${aiPriority}`, aiPriority)}
                                </StatusPill>
                              </span>
                              {slaMatch?.sla && <SlaPill sla={slaMatch.sla} />}
                              <span className="text-[10px] text-slate-400">{sak.ventet}</span>
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                </>
              )}
            </Card>
          </div>

          <Card title={t("customers.serviceInbox.backendStatusTitle")} subtitle={t("customers.serviceInbox.backendStatusSubtitle")} className="col-span-12">
            <ul className="grid grid-cols-3 gap-4 text-[12px] text-slate-600">
              <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>{t("customers.serviceInbox.backendCommLog")}</span><span className="text-emerald-600 font-semibold">{t("customers.serviceInbox.statusOk")}</span></li>
              <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>{t("customers.serviceInbox.backendCaseModule")}</span><span className="text-emerald-600 font-semibold">{t("customers.serviceInbox.statusOk")}</span></li>
              <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>{t("customers.serviceInbox.backendAiDraft")}</span><span className="text-emerald-600 font-semibold">{t("customers.serviceInbox.statusOk")}</span></li>
            </ul>
          </Card>
        </>
      )}
    </NerveShell>
    {valgtSak && <SakDetaljDrawerOverlay record={valgtSak} onClose={() => setValgtSak(null)} />}
    {showNySak && (
      <NySakModal
        onClose={() => setShowNySak(false)}
        onCreated={(id) => {
          setShowNySak(false);
          qc.invalidateQueries({
            predicate: (q) =>
              Array.isArray(q.queryKey) &&
              typeof q.queryKey[0] === "string" &&
              q.queryKey[0].startsWith("/api/admin/support"),
          });
          // Åpne den nye saken i drawer-en med en gang så agenten kan svare.
          const sp = new URLSearchParams(window.location.search);
          sp.set("sak", id);
          window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}`);
        }}
      />
    )}
    </>
  );
}

