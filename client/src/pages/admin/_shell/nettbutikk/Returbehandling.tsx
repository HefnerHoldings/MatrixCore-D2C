import { Fragment, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Donut, Sparkline, StatusPill, ACCENTS, useNerveNavSelect } from "../shared/_shell";
import { useOrders, useOrderStats, useWithdrawals, formatCurrency, formatRelative, fetchJson, type OrderRow } from "@/hooks/useAdminApi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { TrackingTimeline, type TrackingTimelineEvent } from "@/components/admin/TrackingTimeline";
import { EmailNotificationPill } from "@/components/admin/EmailNotificationPill";
import { ReturnAuditTimeline, ReturnSupportThreadPanel } from "@/components/admin/ReturnAuditTimeline";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Task #1044 — re-sendings-historikk fra audit-loggen, returneres
// av GET /api/admin/withdrawals/:id sammen med tracking-events.
type ResendEntry = {
  id: string;
  at: string;
  adminLabel: string | null;
  recipient: string | null;
  dispatchStatus: string | null;
};

// Task #615 — laster sporings-events for én angrerett-sak når den
// utvides. Egen komponent så vi unngår Hooks-i-loop-problemet og
// holder fetch billig (kun ekspanderte rader). Task #1044 — samme
// fetch returnerer også audit-historikk for re-sendinger så vi
// viser «Sendt på nytt N ganger — sist av X kl. tidspunkt».
function WithdrawalDetailPanel({ withdrawalId, hasTracking }: { withdrawalId: string; hasTracking: boolean }) {
  const { t } = useTranslation();
  const q = useQuery<{ events: TrackingTimelineEvent[]; resendHistory: ResendEntry[] }>({
    queryKey: ["/api/admin/withdrawals", withdrawalId, "detail"],
    queryFn: async () => {
      const res = await fetchJson<{ events?: TrackingTimelineEvent[]; resendHistory?: ResendEntry[] }>(
        `/api/admin/withdrawals/${withdrawalId}`,
      );
      return { events: res.events ?? [], resendHistory: res.resendHistory ?? [] };
    },
    staleTime: 60_000,
  });
  if (q.isLoading) {
    return <div className="text-[11px] text-slate-500" data-testid={`tracking-loading-${withdrawalId}`}>{t("returns.tracking.loading")}</div>;
  }
  if (q.isError) {
    return <div className="text-[11px] text-rose-600" data-testid={`tracking-error-${withdrawalId}`}>{t("returns.tracking.error")}</div>;
  }
  const resends = q.data?.resendHistory ?? [];
  return (
    <div className="mt-2 space-y-3">
      {hasTracking && (
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-2">{t("returns.tracking.headerCarrier")}</div>
          <TrackingTimeline
            events={q.data?.events ?? []}
            testIdPrefix={`withdrawal-tracking-${withdrawalId}`}
          />
        </div>
      )}
      {resends.length > 0 && (
        <div data-testid={`panel-resend-history-${withdrawalId}`}>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">{t("returns.resend.title")}</div>
          {(() => {
            const last = resends[0];
            const lastAt = new Date(last.at).toLocaleString("nb-NO", {
              day: "2-digit", month: "2-digit", year: "numeric",
              hour: "2-digit", minute: "2-digit",
            });
            return (
              <div className="text-[11px] text-slate-600" data-testid={`text-resend-summary-${withdrawalId}`}>
                {t("returns.resend.summary", { count: resends.length })}
                <span className="font-medium text-slate-800">{last.adminLabel || t("returns.unknown")}</span> {lastAt}
                {last.recipient ? t("returns.resend.toRecipient", { recipient: last.recipient }) : ""}
              </div>
            );
          })()}
          {resends.length > 1 && (
            <ul className="mt-1 space-y-0.5">
              {resends.slice(1).map((r) => {
                const at = new Date(r.at).toLocaleString("nb-NO", {
                  day: "2-digit", month: "2-digit", year: "numeric",
                  hour: "2-digit", minute: "2-digit",
                });
                return (
                  <li
                    key={r.id}
                    className="text-[11px] text-slate-500"
                    data-testid={`text-resend-entry-${r.id}`}
                  >
                    {at} · {r.adminLabel || t("returns.unknown")}
                    {r.recipient ? ` → ${r.recipient}` : ""}
                    {r.dispatchStatus && r.dispatchStatus !== "sent" ? ` (${r.dispatchStatus})` : ""}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const accent = ACCENTS.blue;
const nav = nettbutikkNav("rma");

const cancelStatusTone: Record<string, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  cancelled:  "neutral",
  refunded:   "ok",
  failed:     "crit",
  fraud_held: "warn",
};

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

const policyTogglesState: boolean[] = [true, true, true, false, false, true];

function ordreLabel(o: OrderRow): string {
  const fn = (o.firstName || "").trim();
  const ln = (o.lastName || "").trim();
  return `${fn} ${ln}`.trim() || o.phone;
}

const withdrawalStatusTone: Record<string, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  pending:    "warn",
  approved:   "info",
  in_transit: "info",
  received:   "info",
  // Task #2004 (RR-2) — `received_inspecting` er mellomstatus mellom
  // mottatt-på-lager og refundert; admin/lager inspiserer pakka før
  // pengene utbetales (RR-3 bygger inspeksjons-skjermen).
  received_inspecting: "warn",
  rejected:   "neutral",
  refunded:   "ok",
};

// Task #2004 (RR-2) — auto-decision-pillen viser hva motoren har
// avgjort på saken. Tone speiler hvor mye admin trenger å gjøre noe.
const autoDecisionTone: Record<string, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  auto_approve:  "ok",
  manual_review: "warn",
  auto_reject:   "neutral",
  snoozed:       "info",
};

// Task #2005 (RR-3) — hard-gate i UI: disable «marker som refundert»-
// knappen når det ikke finnes en finalisert (ready_for_refund) tilstand-
// kontroll for ordren. Vi henter alle inspeksjoner (kø) én gang og
// indekserer på orderId → status, så hver rad kan vise riktig CTA.
type InspectionQueueResponse = {
  items: Array<{
    request: { id: string; orderId: string };
    inspection: { id: string; status: string; calculatedRefundOre: number; conditionCode: string } | null;
  }>;
};

function useInspectionStatusByOrder() {
  const q = useQuery<InspectionQueueResponse>({
    queryKey: ["/api/admin/return-inspection", "all"],
    queryFn: () => fetchJson("/api/admin/return-inspection?onlyOpen=false"),
    staleTime: 30_000,
  });
  return useMemo(() => {
    const map = new Map<string, { status: string; calculatedRefundOre: number; conditionCode: string } | null>();
    for (const item of q.data?.items ?? []) {
      map.set(item.request.orderId, item.inspection);
    }
    return map;
  }, [q.data]);
}


export default function Returbehandling() {
  const { t } = useTranslation();
  const withdrawalStatusLabel: Record<string, string> = {
    pending:    t("returns.statusLabel.pending"),
    approved:   t("returns.statusLabel.approved"),
    in_transit: t("returns.statusLabel.in_transit"),
    received:   t("returns.statusLabel.received"),
    received_inspecting: t("returns.statusLabel.received_inspecting"),
    rejected:   t("returns.statusLabel.rejected"),
    refunded:   t("returns.statusLabel.refunded"),
  };
  const autoDecisionLabel: Record<string, string> = {
    auto_approve:  t("returns.autoDecision.auto_approve"),
    manual_review: t("returns.autoDecision.manual_review"),
    auto_reject:   t("returns.autoDecision.auto_reject"),
    snoozed:       t("returns.autoDecision.snoozed"),
  };
  const ordersQ = useOrders({ limit: 100 });
  const inspectionByOrder = useInspectionStatusByOrder();
  const statsQ = useOrderStats(30);
  const withdrawalsQ = useWithdrawals({ limit: 50 });
  const qc = useQueryClient();
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);
  // Task #2061 — fane-valg i utvidet rad. Standard er «sporing» som
  // bevarer tidligere oppførsel (kun tracking + resend-historikk).
  const [detailTab, setDetailTab] = useState<"sporing" | "tidslinje" | "support">("sporing");

  // Task #2007 (RR-5) — tabs, filtre og bulk-utvalg.
  const [rmaTab, setRmaTab] = useState<"angrerett" | "reklamasjon" | "bytt" | "inspeksjon">("angrerett");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterFraudOnly, setFilterFraudOnly] = useState<boolean>(false);
  const [filterMinAmount, setFilterMinAmount] = useState<string>("");
  const [filterFromDate, setFilterFromDate] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Task #2007 (RR-5) — bulk-bekreftelse: dry-run henter aggregat
  // (antall + total foreslått refusjon i øre + skipped) før selve
  // mutasjonen kjøres. Modal viser tallene så admin ikke utløser
  // noe ved et uhell.
  interface BulkDryRun {
    targetCount: number;
    skippedCount: number;
    totalProposedOre: number;
    targetIds: string[];
    skipped?: Array<{ id: string; reason: string }>;
  }
  interface BulkConfirmState {
    action: "approve" | "reject";
    reason?: string;
    ids: string[];
    dry?: BulkDryRun;
    loading: boolean;
    error?: string;
  }
  const [bulkConfirm, setBulkConfirm] = useState<BulkConfirmState | null>(null);
  const bulkMut = useMutation({
    mutationFn: async (vars: { ids: string[]; action: "approve" | "reject"; reason?: string; dryRun?: boolean }) => {
      return fetchJson<BulkDryRun & { dryRun: boolean; processed?: number; action: string }>(
        `/api/admin/withdrawals/bulk`,
        { method: "POST", body: JSON.stringify(vars) },
      );
    },
    onSuccess: (res) => {
      if (res.dryRun) return;
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey?.[0] ?? "").startsWith("/api/admin/withdrawals") });
      setSelectedIds(new Set());
      setBulkConfirm(null);
      toast({
        title: t("returns.bulk.done", { defaultValue: "Bulk-handling fullført" }),
        description: `Behandlet: ${res.processed ?? 0}, hoppet over: ${res.skippedCount ?? 0}`,
      });
    },
    onError: (e: Error) => {
      setBulkConfirm((p) => (p ? { ...p, loading: false, error: e.message } : p));
      toast({ title: t("returns.bulk.failed", { defaultValue: "Feil i bulk" }), description: e.message, variant: "destructive" });
    },
  });

  async function openBulkConfirm(action: "approve" | "reject", reason?: string) {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkConfirm({ action, reason, ids, loading: true });
    try {
      const dry = await fetchJson<BulkDryRun>("/api/admin/withdrawals/bulk", {
        method: "POST",
        body: JSON.stringify({ ids, action, reason, dryRun: true }),
      });
      setBulkConfirm({ action, reason, ids, dry, loading: false });
    } catch (e) {
      setBulkConfirm({ action, reason, ids, loading: false, error: (e as Error).message });
    }
  }

  // Task #2004 (RR-2) — admin overstyrer eller re-kjører motoren.
  const overrideMut = useMutation({
    mutationFn: async (vars: { id: string; action: "rerun" | "force_approve" | "force_reject"; reason?: string }) => {
      return fetchJson(`/api/admin/withdrawals/${vars.id}/auto-decision/override`, {
        method: "POST",
        body: JSON.stringify({ action: vars.action, reason: vars.reason }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals?limit=50"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals"] });
      toast({ title: t("returns.autoDecision.toastUpdated") });
    },
    onError: (err: Error) => {
      toast({ title: t("returns.autoDecision.toastFailed"), description: err.message, variant: "destructive" });
    },
  });

  // Task #449 — admin-handlinger på en angrerett-sak. Treffer
  // PATCH /api/admin/withdrawals/:id og invaliderer lista.
  const actionMut = useMutation({
    mutationFn: async (vars: { id: string; action: "approve" | "reject" | "mark_refunded"; refundAmount?: number; rejectionReason?: string }) => {
      return fetchJson(`/api/admin/withdrawals/${vars.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: vars.action,
          refundAmount: vars.refundAmount,
          rejectionReason: vars.rejectionReason,
        }),
      });
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals?limit=50"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals"] });
      toast({ title: vars.action === "approve" ? t("returns.toast.approved") : vars.action === "reject" ? t("returns.toast.rejected") : t("returns.toast.markedRefunded") });
      setActingId(null);
    },
    onError: (err: Error) => {
      toast({ title: t("returns.toast.actionFailed"), description: err.message, variant: "destructive" });
      setActingId(null);
    },
  });

  // Task #628 — «Send på nytt» av returlapp-e-posten når kunden har
  // mistet eller slettet bekreftelsen. Overstyrer dispatcher-en sin
  // idempotens-lås på server. Audit-loggføres automatisk.
  const resendLabelMut = useMutation({
    mutationFn: async (vars: { id: string; recipientOverride?: string }): Promise<{ ok: boolean; recipient: string; attachmentIncluded: boolean }> => {
      const body = vars.recipientOverride ? { recipientOverride: vars.recipientOverride } : {};
      const res = await fetch(`/api/admin/withdrawals/${vars.id}/return-label/resend`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`${res.status} ${res.statusText}${text ? ` — ${text}` : ""}`);
      }
      return res.json();
    },
    onSuccess: (data, vars) => {
      // Task #1044 — refetch detalj-endepunktet så audit-historikken
      // i rad-utvidelsen oppdateres umiddelbart.
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals", vars.id, "detail"] });
      // Task #630 — refetch listen så varslings-pillen oppdateres umiddelbart.
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals?limit=50"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals"] });
      const parts: string[] = [];
      if (data.recipient) parts.push(t("returns.toast.resendSentTo", { recipient: data.recipient }));
      if (data.attachmentIncluded === false) parts.push(t("returns.toast.resendNoPdf"));
      toast({ title: t("returns.toast.resendSuccess"), description: parts.join(" · ") || undefined });
      setResendDialog(null);
    },
    onError: (err: Error) => {
      toast({ title: t("returns.toast.resendFailed"), description: err.message, variant: "destructive" });
    },
  });

  // Task #1043 — dialog for å valgfritt overstyre mottaker-e-post
  // når kunden har byttet adresse eller skrev feil i checkout.
  const [resendDialog, setResendDialog] = useState<{ id: string; defaultEmail: string } | null>(null);
  const [resendRecipient, setResendRecipient] = useState("");
  const [resendError, setResendError] = useState<string | null>(null);
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const openResendDialog = (id: string, defaultEmail: string) => {
    setResendRecipient(defaultEmail);
    setResendError(null);
    setResendDialog({ id, defaultEmail });
  };
  const submitResend = () => {
    if (!resendDialog) return;
    const trimmed = resendRecipient.trim();
    if (!trimmed || !emailRegex.test(trimmed)) {
      setResendError(t("returns.dialog.invalidEmail"));
      return;
    }
    setResendError(null);
    const override = trimmed === resendDialog.defaultEmail.trim() ? undefined : trimmed;
    resendLabelMut.mutate({ id: resendDialog.id, recipientOverride: override });
  };

  // Task #611 — retry fraktlapp-bestilling når PostNord/Bring var nede
  // under create-flyt eller ordren manglet adresse. Idempotent på server.
  const retryLabelMut = useMutation({
    mutationFn: async (vars: { id: string }): Promise<{ withdrawal: unknown; retried: boolean; isStub?: boolean; reason?: string }> => {
      const res = await fetch(`/api/admin/withdrawals/${vars.id}/retry-label`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`${res.status} ${res.statusText}${text ? ` — ${text}` : ""}`);
      }
      return res.json();
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals?limit=50"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/withdrawals"] });
      toast({
        title: data.retried ? t("returns.toast.labelOrdered") : t("returns.toast.labelExists"),
        description: data.isStub ? t("returns.toast.labelStub") : undefined,
      });
    },
    onError: (err: Error) => {
      toast({ title: t("returns.toast.labelOrderFailed"), description: err.message, variant: "destructive" });
    },
  });

  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const all = ordersQ.data || [];
  const stats = statsQ.data;
  const withdrawals = withdrawalsQ.data?.withdrawals || [];
  const pendingWithdrawals = withdrawals.filter((w) => w.withdrawal.status === "pending");
  const refundedWithdrawals = withdrawals.filter((w) => w.withdrawal.status === "refunded");
  const totalRefundedBelop = refundedWithdrawals.reduce((s, w) => s + Number(w.withdrawal.refundAmount || 0), 0);
  const totalProposedBelop = withdrawals
    .filter((w) => ["pending", "approved", "in_transit", "received"].includes(w.withdrawal.status))
    .reduce((s, w) => s + Number(w.withdrawal.proposedRefundAmount || 0), 0);

  // Task #2007 (RR-5) — tab + filter-pipeline. requestType-feltet er ikke
  // i WithdrawalRow-typen, så vi caster lokalt for å unngå any-spredning.
  const filteredWithdrawals = useMemo(() => {
    const minOre = filterMinAmount ? Math.round(parseFloat(filterMinAmount) * 100) : null;
    const fromTs = filterFromDate ? new Date(filterFromDate).getTime() : null;
    return withdrawals.filter(({ withdrawal: w }) => {
      const rt = (w as { requestType?: string }).requestType ?? "angrerett";
      if (rmaTab === "bytt" && rt !== "bytt") return false;
      if (rmaTab === "reklamasjon" && rt !== "reklamasjon") return false;
      if (rmaTab === "angrerett" && rt !== "angrerett") return false;
      if (rmaTab === "inspeksjon" && !["received", "approved", "in_transit"].includes(w.status)) return false;
      if (filterStatus !== "all" && w.status !== filterStatus) return false;
      if (filterFraudOnly) {
        const flagged = (w as { autoDecisionReason?: { fraudSignals?: Array<{ flagged?: boolean }> } })
          .autoDecisionReason?.fraudSignals?.some?.((s) => s.flagged);
        if (!flagged) return false;
      }
      if (minOre != null) {
        const amount = Number(w.proposedRefundAmount || w.refundAmount || 0);
        if (amount < minOre) return false;
      }
      if (fromTs != null && new Date(w.requestedAt).getTime() < fromTs) return false;
      return true;
    });
  }, [withdrawals, rmaTab, filterStatus, filterFraudOnly, filterMinAmount, filterFromDate]);

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleSelectAllVisible() {
    setSelectedIds((prev) => {
      const visible = filteredWithdrawals.slice(0, 30).map((w) => w.withdrawal.id);
      const allSelected = visible.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allSelected) { for (const id of visible) next.delete(id); }
      else { for (const id of visible) next.add(id); }
      return next;
    });
  }
  function exportBulkCsv() {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds).join(",");
    window.open(`/api/admin/withdrawals/bulk-export?ids=${encodeURIComponent(ids)}`, "_blank");
  }

  const cancelled = useMemo(
    () => all.filter((o) => ["cancelled", "refunded", "failed", "fraud_held"].includes(o.status)),
    [all],
  );

  const cancelByStatus = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of cancelled) m.set(o.status, (m.get(o.status) || 0) + 1);
    return Array.from(m.entries());
  }, [cancelled]);

  const cancelByCustomer = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of cancelled) {
      const k = ordreLabel(o);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [cancelled]);

  const totalAvbruttBelop = cancelled.reduce((s, o) => s + Number(o.orderValue || 0), 0);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={[t("returns.crumbStore"), t("returns.crumbReturns")]}
      pageTitle={t("returns.pageTitle")}
      pageSubtitle={t("returns.pageSubtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-rma">{t("returns.export")}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-rma">{t("returns.newRma")}</button>
        </>
      }
    >
      <StateNote tone="warn" testId="state-disclaimer-rma">
        {t("returns.disclaimer")}
      </StateNote>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-section-title-angrerett">{t("returns.withdrawal.sectionTitle")}</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {withdrawalsQ.isSuccess
            ? t("returns.withdrawal.summary", { pending: pendingWithdrawals.length, refunded: refundedWithdrawals.length, amount: formatCurrency(totalRefundedBelop) })
            : t("returns.withdrawal.summaryLoading")}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("returns.kpi.unprocessed")} value={String(pendingWithdrawals.length)} sub={t("returns.kpi.unprocessedSub")} delta={t("returns.kpi.unprocessedDelta", { count: withdrawals.length })} deltaTone="neutral" icon="⏳" />
        <KpiCard accent={accent} label={t("returns.kpi.openCases")} value={String(withdrawals.filter((w) => ["approved", "in_transit", "received"].includes(w.withdrawal.status)).length)} sub={t("returns.kpi.openCasesSub")} delta={t("returns.kpi.openCasesDelta", { amount: formatCurrency(totalProposedBelop) })} deltaTone="neutral" icon="◑" />
        <KpiCard accent={accent} label={t("returns.kpi.refunded")} value={String(refundedWithdrawals.length)} sub={t("returns.kpi.refundedSub")} delta={t("returns.kpi.refundedDelta", { amount: formatCurrency(totalRefundedBelop) })} deltaTone="up" icon="$" />
        <KpiCard accent={accent} label={t("returns.kpi.rejected")} value={String(withdrawals.filter((w) => w.withdrawal.status === "rejected").length)} sub={t("returns.kpi.rejectedSub")} delta={t("returns.kpi.dash")} deltaTone="neutral" icon="×" />
      </div>

      {/* Task #2007 (RR-5) — tabs + filter-rad + bulk-bar */}
      <div className="flex items-center gap-1 border-b border-slate-200" data-testid="rma-tabs">
        {([
          ["angrerett", "Angrerett"],
          ["reklamasjon", "Reklamasjon"],
          ["bytt", "Bytt"],
          ["inspeksjon", "Inspeksjons-kø"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => { setRmaTab(id); setSelectedIds(new Set()); }}
            className={`px-3 py-1.5 text-[12px] -mb-px border-b-2 ${rmaTab === id ? `${accent.text} border-current font-semibold` : "border-transparent text-slate-600 hover:text-slate-900"}`}
            data-testid={`tab-rma-${id}`}
          >{label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3 mt-2" data-testid="rma-filters">
        <label className="text-[11px] text-slate-600">Status:
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="ml-1 border border-slate-200 rounded px-2 py-1 text-[11px]" data-testid="filter-status">
            <option value="all">Alle</option>
            <option value="pending">Avventer</option>
            <option value="approved">Godkjent</option>
            <option value="in_transit">Underveis</option>
            <option value="received">Mottatt</option>
            <option value="refunded">Refundert</option>
            <option value="rejected">Avvist</option>
          </select>
        </label>
        <label className="text-[11px] text-slate-600">Fra dato:
          <input type="date" value={filterFromDate} onChange={(e) => setFilterFromDate(e.target.value)} className="ml-1 border border-slate-200 rounded px-2 py-1 text-[11px]" data-testid="filter-from-date" />
        </label>
        <label className="text-[11px] text-slate-600">Min. beløp (kr):
          <input type="number" value={filterMinAmount} onChange={(e) => setFilterMinAmount(e.target.value)} className="ml-1 border border-slate-200 rounded px-2 py-1 text-[11px] w-20" placeholder="0" data-testid="filter-min-amount" />
        </label>
        <label className="text-[11px] text-slate-600 inline-flex items-center gap-1">
          <input type="checkbox" checked={filterFraudOnly} onChange={(e) => setFilterFraudOnly(e.target.checked)} data-testid="filter-fraud-only" />
          Kun fraud-flagget
        </label>
        {selectedIds.size > 0 && (
          <div className="ml-auto flex items-center gap-2 bg-slate-50 border border-slate-200 rounded px-2 py-1" data-testid="bulk-bar">
            <span className="text-[11px] text-slate-700">{selectedIds.size} valgt</span>
            <button
              disabled={bulkMut.isPending}
              onClick={() => openBulkConfirm("approve")}
              className="text-[11px] bg-emerald-600 text-white rounded px-2 py-1 hover:bg-emerald-700 disabled:opacity-50"
              data-testid="btn-bulk-approve"
            >Godkjenn alle</button>
            <button
              disabled={bulkMut.isPending}
              onClick={() => {
                const reason = window.prompt("Avvis-årsak (vises til kunden)?") ?? "";
                if (reason) openBulkConfirm("reject", reason);
              }}
              className="text-[11px] bg-rose-600 text-white rounded px-2 py-1 hover:bg-rose-700 disabled:opacity-50"
              data-testid="btn-bulk-reject"
            >Avvis alle</button>
            <button
              onClick={exportBulkCsv}
              className="text-[11px] border border-slate-300 rounded px-2 py-1 hover:bg-white"
              data-testid="btn-bulk-export"
            >Eksporter CSV</button>
            <button
              onClick={() => setSelectedIds(new Set())}
              className="text-[11px] text-slate-500 hover:text-slate-800 px-1"
              data-testid="btn-bulk-clear"
            >×</button>
          </div>
        )}
      </div>

      <Card title={t("returns.list.title")} subtitle={t("returns.list.subtitle", { count: filteredWithdrawals.length })}>
        {withdrawalsQ.isLoading && <StateNote testId="state-withdrawal-loading">{t("returns.list.loading")}</StateNote>}
        {withdrawalsQ.isError && <StateNote testId="state-withdrawal-error" tone="warn">{t("returns.list.error", { message: (withdrawalsQ.error as Error).message })}</StateNote>}
        {withdrawalsQ.isSuccess && filteredWithdrawals.length === 0 && <StateNote testId="state-withdrawal-empty">{t("returns.list.empty")}</StateNote>}
        {withdrawals.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2 w-6">
                  <input type="checkbox" onChange={toggleSelectAllVisible} aria-label="Velg alle" data-testid="checkbox-select-all" />
                </th>
                <th className="text-left py-2">{t("returns.list.col.received")}</th>
                <th className="text-left">{t("returns.list.col.customer")}</th>
                <th className="text-left">{t("returns.list.col.order")}</th>
                <th className="text-right">{t("returns.list.col.proposed")}</th>
                <th className="text-left pl-4">{t("returns.list.col.status")}</th>
                <th className="text-left">{t("returns.list.col.tracking")}</th>
                <th className="text-left">{t("returns.list.col.reason")}</th>
                <th className="text-right">{t("returns.list.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredWithdrawals.slice(0, 30).map(({ withdrawal: w, order, customer, front, notification }) => {
                const navn = customer ? `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || (customer.email || "—") : (order ? `${order.firstName || ""} ${order.lastName || ""}`.trim() : "—");
                const proposed = w.proposedRefundAmount != null ? Number(w.proposedRefundAmount) : (w.refundAmount != null ? Number(w.refundAmount) : Number(order?.orderValue || 0));
                const isExpanded = actingId === w.id;
                const isPending = w.status === "pending";
                const isApprovedTrack = ["approved", "in_transit", "received"].includes(w.status);
                const busy = actionMut.isPending && actionMut.variables?.id === w.id;
                return (
                  <Fragment key={w.id}>
                    <tr className="border-b border-slate-50 last:border-0" data-testid={`row-withdrawal-${w.id}`}>
                      <td className="py-2.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(w.id)}
                          onChange={() => toggleSelected(w.id)}
                          aria-label={`Velg ${w.id}`}
                          data-testid={`checkbox-select-${w.id}`}
                        />
                      </td>
                      <td className="py-2.5 text-[11px] text-slate-500">{formatRelative(w.requestedAt)}</td>
                      <td className="text-slate-800 text-[13px]">
                        <div>{navn || "—"}</div>
                        <div className="text-[10px] text-slate-400">{front?.name || ""}</div>
                      </td>
                      <td className="font-mono text-[12px] text-slate-700">{order?.wooOrderId || w.orderId.slice(0, 8)}</td>
                      <td className="text-right font-semibold tabular-nums" data-testid={`text-proposed-${w.id}`}>{formatCurrency(proposed)}</td>
                      <td className="pl-4">
                        <div className="flex flex-col gap-1">
                          <StatusPill tone={withdrawalStatusTone[w.status] || "neutral"}>{withdrawalStatusLabel[w.status] || w.status}</StatusPill>
                          {(w as { autoDecision?: string }).autoDecision && (
                            <span data-testid={`pill-auto-decision-${w.id}`}>
                              <StatusPill tone={autoDecisionTone[(w as { autoDecision?: string }).autoDecision!] || "neutral"}>
                                {autoDecisionLabel[(w as { autoDecision?: string }).autoDecision!] || (w as { autoDecision?: string }).autoDecision}
                              </StatusPill>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-[11px] text-slate-600 font-mono" data-testid={`text-tracking-${w.id}`}>
                        {w.trackingNumber ? (
                          <div className="flex flex-col gap-0.5">
                            <span title={w.carrierState || ""}>{(w.carrier || "PostNord").toUpperCase()} {w.trackingNumber}</span>
                            {w.shippingLabelUrl && (
                              <a
                                href={w.shippingLabelUrl}
                                target="_blank"
                                rel="noreferrer"
                                className={`${accent.text} text-[10px] hover:underline`}
                                data-testid={`link-label-${w.id}`}
                              >
                                {t("returns.list.downloadLabel")}
                              </a>
                            )}
                            {/* Task #630 — varslingsstatus for returlapp-e-posten. */}
                            {(notification || w.shippingLabelUrl) && (
                              <EmailNotificationPill
                                notification={notification}
                                testId={`pill-return-label-notification-${w.id}`}
                              />
                            )}
                          </div>
                        ) : w.carrierState === "label_failed" ? (
                          <span className="text-rose-600 text-[10px]" data-testid={`text-label-failed-${w.id}`}>{t("returns.list.labelFailed")}</span>
                        ) : "—"}
                      </td>
                      <td className="text-slate-600 text-[12px] max-w-[200px] truncate" title={w.reason || ""}>{w.reason || "—"}</td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          onClick={() => setActingId(isExpanded ? null : w.id)}
                          className={`text-[11px] ${accent.text} font-medium hover:underline`}
                          data-testid={`btn-behandle-withdrawal-${w.id}`}
                        >
                          {isExpanded ? t("returns.list.close") : t("returns.list.process")} →
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/50" data-testid={`row-actions-${w.id}`}>
                        <td colSpan={9} className="px-3 py-3">
                          <div className="flex flex-col gap-2 text-[12px]">
                            <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-600">
                              <div><span className="text-slate-400">{t("returns.expand.proposedRefund")}</span> <span className="font-semibold tabular-nums">{formatCurrency(proposed)}</span></div>
                              {(w as { requestType?: string }).requestType && (
                                <div data-testid={`text-request-type-${w.id}`}>
                                  <span className="text-slate-400">Type:</span>{" "}
                                  <span className="font-medium">{(w as { requestType?: string }).requestType}</span>
                                </div>
                              )}
                              {(w as { customerReasonCode?: string }).customerReasonCode && (
                                <div data-testid={`text-reason-code-${w.id}`}>
                                  <span className="text-slate-400">Årsak:</span>{" "}
                                  <span className="font-medium">{(w as { customerReasonCode?: string }).customerReasonCode}</span>
                                </div>
                              )}
                              {(w as { customerReasonText?: string }).customerReasonText && (
                                <div className="basis-full" data-testid={`text-reason-text-${w.id}`}>
                                  <span className="text-slate-400">Kundens utdyping:</span>{" "}
                                  <span>{(w as { customerReasonText?: string }).customerReasonText}</span>
                                </div>
                              )}
                              {(w as { autoDecisionReason?: { fraudSignals?: Array<{ flagged?: boolean }> } }).autoDecisionReason?.fraudSignals?.some?.((s) => s.flagged) && (
                                <div data-testid={`text-fraud-flag-${w.id}`} className="text-amber-700 font-medium">
                                  ⚠ Fraud-signal: kunden har ≥3 returer på 90 dager
                                </div>
                              )}
                              {w.lineSelections && (
                                <div><span className="text-slate-400">{t("returns.expand.lines")}</span> {t("returns.expand.linesValue", { count: w.lineSelections.reduce((s, l) => s + l.quantity, 0) })}</div>
                              )}
                              {w.customerPhotoPath && (
                                <div>
                                  <span className="text-slate-400">{t("returns.expand.photoEvidence")}</span>{" "}
                                  <a href={w.customerPhotoPath} target="_blank" rel="noreferrer" className={`${accent.text} hover:underline`} data-testid={`link-photo-${w.id}`}>{t("returns.expand.openPhoto")}</a>
                                </div>
                              )}
                              {w.receivedAt && (
                                <div><span className="text-slate-400">{t("returns.expand.receivedAt")}</span> {formatRelative(w.receivedAt)}</div>
                              )}
                              {w.carrierState && (
                                <div><span className="text-slate-400">{t("returns.expand.shippingStatus")}</span> {w.carrierState}{w.carrierUpdatedAt ? ` (${formatRelative(w.carrierUpdatedAt)})` : ""}</div>
                              )}
                            </div>
                            {/* Task #2004 (RR-2) — auto-decision-detaljer:
                                begrunnelser fra motoren + soft-flagg + override-knapper. */}
                            {(() => {
                              const ad = (w as { autoDecision?: string; autoDecisionReason?: { rr2?: { reasons?: Array<{ code: string; message: string }>; softFlags?: Array<{ code: string; message: string }> }; rr2Override?: { decision: string; reason?: string | null } } }).autoDecisionReason?.rr2;
                              const adOverride = (w as { autoDecisionReason?: { rr2Override?: { decision: string; reason?: string | null } } }).autoDecisionReason?.rr2Override;
                              if (!ad && !adOverride) return null;
                              return (
                                <div className="rounded border border-slate-200 bg-white p-2 text-[11px]" data-testid={`panel-auto-decision-${w.id}`}>
                                  <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">{t("returns.autoDecision.panelTitle")}</div>
                                  {ad?.reasons && ad.reasons.length > 0 && (
                                    <ul className="list-disc pl-4 space-y-0.5 text-slate-700" data-testid={`list-auto-decision-reasons-${w.id}`}>
                                      {ad.reasons.map((r) => <li key={r.code}><span className="font-mono text-[10px] text-slate-400">{r.code}</span> — {r.message}</li>)}
                                    </ul>
                                  )}
                                  {ad?.softFlags && ad.softFlags.length > 0 && (
                                    <div className="mt-1.5">
                                      <div className="text-[10px] uppercase tracking-wider text-amber-700 mb-0.5">{t("returns.autoDecision.softFlags")}</div>
                                      <ul className="list-disc pl-4 space-y-0.5 text-amber-800">
                                        {ad.softFlags.map((r) => <li key={r.code}>{r.message}</li>)}
                                      </ul>
                                    </div>
                                  )}
                                  {adOverride && (
                                    <div className="mt-1.5 text-slate-600">
                                      <span className="text-amber-700 font-medium">{t("returns.autoDecision.overridden")}:</span>{" "}
                                      {adOverride.decision}{adOverride.reason ? ` — ${adOverride.reason}` : ""}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                            {/* Task #615 + #1044 + #2061 — fane-valg mellom
                                sporings-tidslinje for retur-pakka, kronologisk
                                audit-tidslinje (alle hendelser på saken) og
                                koblet kundeservice-tråd. */}
                            <div className="border border-slate-200 rounded bg-white">
                              <div className="flex items-center gap-1 border-b border-slate-100 px-2" data-testid={`detail-tabs-${w.id}`}>
                                {([
                                  ["sporing", "Sporing"],
                                  ["tidslinje", "Tidslinje"],
                                  ["support", "Support"],
                                ] as const).map(([id, label]) => (
                                  <button
                                    key={id}
                                    onClick={() => setDetailTab(id)}
                                    className={`px-2.5 py-1.5 text-[11px] -mb-px border-b-2 ${detailTab === id ? `${accent.text} border-current font-semibold` : "border-transparent text-slate-600 hover:text-slate-900"}`}
                                    data-testid={`tab-detail-${id}-${w.id}`}
                                  >{label}</button>
                                ))}
                              </div>
                              <div className="p-2">
                                {detailTab === "sporing" && (
                                  <WithdrawalDetailPanel withdrawalId={w.id} hasTracking={!!w.trackingNumber} />
                                )}
                                {detailTab === "tidslinje" && (
                                  <ReturnAuditTimeline withdrawalId={w.id} />
                                )}
                                {detailTab === "support" && (
                                  <ReturnSupportThreadPanel withdrawalId={w.id} />
                                )}
                              </div>
                            </div>
                            <div className="flex gap-2 pt-1">
                              {isPending && (
                                <>
                                  <button
                                    disabled={busy}
                                    onClick={() => actionMut.mutate({ id: w.id, action: "approve", refundAmount: proposed })}
                                    className="text-[11px] bg-emerald-600 text-white rounded px-3 py-1.5 hover:bg-emerald-700 disabled:opacity-50"
                                    data-testid={`btn-approve-${w.id}`}
                                  >
                                    {busy ? "…" : t("returns.expand.approve")}
                                  </button>
                                  <button
                                    disabled={busy}
                                    onClick={() => {
                                      const reason = window.prompt(t("returns.expand.rejectPrompt"));
                                      if (reason) actionMut.mutate({ id: w.id, action: "reject", rejectionReason: reason });
                                    }}
                                    className="text-[11px] border border-slate-300 text-slate-700 rounded px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
                                    data-testid={`btn-reject-${w.id}`}
                                  >
                                    {t("returns.expand.reject")}
                                  </button>
                                </>
                              )}
                              {isApprovedTrack && (() => {
                                // RR-3 hard-gate: kreditering krever finalisert
                                // tilstandskontroll. Knappen er disabled med
                                // tooltip-årsak hvis det mangler eller står i
                                // disputed.
                                const insp = inspectionByOrder.get(w.orderId);
                                const ready = insp && insp.status === "ready_for_refund";
                                const disputed = insp && insp.status === "disputed";
                                const blockedReason = !insp
                                  ? t("returns.expand.creditBlocked.noInspection", "Tilstandskontroll mangler — registrer inspeksjon under Retur → Inspeksjon først.")
                                  : disputed
                                    ? t("returns.expand.creditBlocked.disputed", "Inspeksjonen er markert som tvist (skadet). Løs tvisten før kreditering.")
                                    : !ready
                                      ? t("returns.expand.creditBlocked.notReady", "Inspeksjonen er ikke ferdigstilt — åpne Retur → Inspeksjon for å fullføre.")
                                      : null;
                                return (
                                  <span className="inline-flex items-center" title={blockedReason ?? undefined}>
                                    <button
                                      disabled={busy || !!blockedReason}
                                      onClick={() => actionMut.mutate({ id: w.id, action: "mark_refunded", refundAmount: proposed })}
                                      className="text-[11px] bg-amber-500 text-white rounded px-3 py-1.5 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed"
                                      data-testid={`btn-mark-refunded-${w.id}`}
                                    >
                                      {busy ? "…" : t("returns.expand.markRefunded")}
                                    </button>
                                    {blockedReason && (
                                      <span className="ml-2 text-[10px] text-amber-700" data-testid={`text-credit-blocked-${w.id}`}>
                                        ⛔ {blockedReason}
                                      </span>
                                    )}
                                  </span>
                                );
                              })()}
                              {(w.status === "refunded" || w.status === "rejected") && (
                                <span className="text-[11px] text-slate-500 italic">{t("returns.expand.completed")}</span>
                              )}
                              {/* Task #2004 (RR-2) — override-knapper. Re-run kjører
                                  motoren på nytt; force_* setter utfallet manuelt. */}
                              {(w as { autoDecision?: string }).autoDecision && (w as { autoDecision?: string }).autoDecision !== "auto_approve" && w.status !== "refunded" && (
                                <>
                                  <button
                                    disabled={overrideMut.isPending && overrideMut.variables?.id === w.id}
                                    onClick={() => overrideMut.mutate({ id: w.id, action: "rerun" })}
                                    className="text-[11px] border border-slate-300 text-slate-700 rounded px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
                                    data-testid={`btn-override-rerun-${w.id}`}
                                  >{t("returns.autoDecision.rerun")}</button>
                                  <button
                                    disabled={overrideMut.isPending && overrideMut.variables?.id === w.id}
                                    onClick={() => {
                                      const reason = window.prompt(t("returns.autoDecision.overridePrompt")) ?? "";
                                      overrideMut.mutate({ id: w.id, action: "force_approve", reason });
                                    }}
                                    className="text-[11px] border border-emerald-300 text-emerald-700 rounded px-3 py-1.5 hover:bg-emerald-50 disabled:opacity-50"
                                    data-testid={`btn-override-approve-${w.id}`}
                                  >{t("returns.autoDecision.forceApprove")}</button>
                                </>
                              )}
                              {(w.carrierState === "label_failed" || (!w.trackingNumber && w.status !== "rejected")) && (
                                <button
                                  disabled={retryLabelMut.isPending && retryLabelMut.variables?.id === w.id}
                                  onClick={() => retryLabelMut.mutate({ id: w.id })}
                                  className="text-[11px] border border-blue-300 text-blue-700 rounded px-3 py-1.5 hover:bg-blue-50 disabled:opacity-50"
                                  data-testid={`btn-retry-label-${w.id}`}
                                >
                                  {retryLabelMut.isPending && retryLabelMut.variables?.id === w.id ? t("returns.expand.fetchingLabel") : t("returns.expand.getNewLabel")}
                                </button>
                              )}
                              {/* Task #628 — «Send på nytt» av returlapp-e-posten når kunden har mistet bekreftelsen. */}
                              {w.trackingNumber && w.shippingLabelUrl && (
                                <button
                                  disabled={resendLabelMut.isPending && resendLabelMut.variables?.id === w.id}
                                  onClick={() => {
                                    const epost = customer?.email || order?.email || "";
                                    openResendDialog(w.id, epost);
                                  }}
                                  className="text-[11px] border border-slate-300 text-slate-700 rounded px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
                                  data-testid={`btn-resend-return-label-${w.id}`}
                                >
                                  {resendLabelMut.isPending && resendLabelMut.variables?.id === w.id ? t("returns.expand.sending") : t("returns.expand.resendLabel")}
                                </button>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{t("returns.cancelled.sectionTitle")}</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {ordersQ.isSuccess
            ? t("returns.cancelled.summary", { count: cancelled.length, total: all.length, amount: formatCurrency(totalAvbruttBelop) })
            : t("returns.cancelled.summaryLoading")}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("returns.cancelled.kpi.cancelled")}  value={String(cancelled.length)} sub={t("returns.cancelled.kpi.cancelledSub", { total: all.length })} delta={stats ? t("returns.cancelled.kpi.cancelledDelta", { count: stats.cancelledOrders }) : "—"} deltaTone="down" icon="↶" />
        <KpiCard accent={accent} label={t("returns.cancelled.kpi.amount")}   value={`${Math.round(totalAvbruttBelop / 1000)}k`} sub={t("returns.cancelled.kpi.amountSub")}             delta={t("returns.cancelled.kpi.amountDelta")} deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label={t("returns.cancelled.kpi.failed")}   value={stats ? String(stats.failedOrders) : "—"} sub={t("returns.cancelled.kpi.failedSub")}          delta={stats && stats.totalOrders > 0 ? `${Math.round((stats.failedOrders / stats.totalOrders) * 100)}%` : "—"} deltaTone="down" icon="!" />
        <KpiCard accent={accent} label={t("returns.cancelled.kpi.aov")} value={stats ? formatCurrency(stats.averageOrderValue) : "—"} sub={t("returns.cancelled.kpi.aovSub")} delta={t("returns.cancelled.kpi.aovDelta")} deltaTone="neutral" icon="◔" />
      </div>

      <AiInsightRow
        items={[
          { tone: cancelled.length > 0 ? "advarsel" : "advarsel", label: t("returns.insight.cancelLabel"),
            text: t("returns.insight.cancelText", { count: cancelled.length }),
            sub: ordersQ.isError ? t("returns.insight.cancelErrorPrefix", { message: (ordersQ.error as Error).message }) : t("returns.insight.cancelSub"),
            onClick: goto("ordre"), testId: "ai-rma-0" },
          { tone: stats && stats.failedOrders > 0 ? "kritisk" : "advarsel", label: t("returns.insight.failedLabel"),
            text: stats ? t("returns.insight.failedText", { count: stats.failedOrders }) : t("returns.insight.failedFetching"),
            sub: t("returns.insight.failedSub"),
            onClick: goto("svindel"), testId: "ai-rma-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("returns.cancelled.list.title")} subtitle={t("returns.cancelled.list.subtitle", { count: cancelled.length })} className="col-span-7">
          {ordersQ.isLoading && <StateNote testId="state-rma-loading">{t("returns.cancelled.list.loading")}</StateNote>}
          {ordersQ.isError && <StateNote testId="state-rma-error" tone="warn">{t("returns.cancelled.list.error", { message: (ordersQ.error as Error).message })}</StateNote>}
          {ordersQ.isSuccess && cancelled.length === 0 && <StateNote testId="state-rma-empty">{t("returns.cancelled.list.empty")}</StateNote>}
          {cancelled.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">{t("returns.cancelled.col.order")}</th>
                  <th className="text-left">{t("returns.cancelled.col.customer")}</th>
                  <th className="text-left">{t("returns.cancelled.col.channel")}</th>
                  <th className="text-right">{t("returns.cancelled.col.amount")}</th>
                  <th className="text-left pl-4">{t("returns.cancelled.col.status")}</th>
                  <th className="text-right">{t("returns.cancelled.col.time")}</th>
                  <th className="text-right">{t("returns.cancelled.col.action")}</th>
                </tr>
              </thead>
              <tbody>
                {cancelled.slice(0, 20).map((o) => (
                  <tr key={o.id} className="border-b border-slate-50 last:border-0" data-testid={`row-rma-${o.id}`}>
                    <td className="py-2.5 font-mono text-[12px] text-slate-700">{o.orderNumber || o.id.slice(0, 8)}</td>
                    <td className="text-slate-800 text-[13px]">{ordreLabel(o)}</td>
                    <td className="text-slate-600 text-[12px]">{o.source || "—"}</td>
                    <td className="text-right font-semibold tabular-nums">{formatCurrency(Number(o.orderValue || 0))}</td>
                    <td className="pl-4"><StatusPill tone={cancelStatusTone[o.status] || "neutral"}>{o.status}</StatusPill></td>
                    <td className="text-right text-[11px] text-slate-500">{formatRelative(o.createdAt)}</td>
                    <td className="text-right">
                      <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-behandle-${o.id}`}>{t("returns.cancelled.process")}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title={t("returns.statusBreakdown.title")} subtitle={t("returns.statusBreakdown.subtitle", { count: cancelled.length })} className="col-span-5">
          {cancelByStatus.length === 0 ? (
            <StateNote testId="state-status-empty">{t("returns.empty")}</StateNote>
          ) : (
            <div className="flex items-center gap-6">
              <Donut value={cancelled.length > 0 ? Math.round(((cancelByStatus.find((x) => x[0] === "cancelled")?.[1] || 0) / cancelled.length) * 100) : 0} label={String(cancelled.length)} sub={t("returns.statusBreakdown.donutSub")} color={accent.hex} />
              <ul className="flex-1 text-[12px] space-y-2">
                {cancelByStatus.map(([s, n], i) => (
                  <li key={s} className="flex items-center justify-between" data-testid={`legend-status-${i}`}>
                    <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />{s}</span>
                    <span className="text-slate-500 tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("returns.topCustomers.title")} subtitle={t("returns.topCustomers.subtitle")} className="col-span-7">
          {cancelByCustomer.length === 0 ? (
            <StateNote testId="state-cust-empty">{t("returns.topCustomers.empty")}</StateNote>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">{t("returns.topCustomers.col.customer")}</th>
                  <th className="text-right">{t("returns.topCustomers.col.cancellations")}</th>
                  <th className="text-right">{t("returns.topCustomers.col.share")}</th>
                  <th className="text-right">{t("returns.topCustomers.col.trend")}</th>
                </tr>
              </thead>
              <tbody>
                {cancelByCustomer.map(([navn, n]) => (
                  <tr key={navn} className="border-b border-slate-50 last:border-0" data-testid={`row-customer-${navn.replace(/\s+/g, "-").toLowerCase()}`}>
                    <td className="py-2.5 font-medium text-slate-800 text-[13px]">{navn}</td>
                    <td className="text-right tabular-nums">{n}</td>
                    <td className="text-right tabular-nums text-slate-600">{cancelled.length > 0 ? `${Math.round((n / cancelled.length) * 100)}%` : "—"}</td>
                    <td className="text-right"><div className="inline-block"><Sparkline data={[1, 1, n - 1, n, n]} color={accent.hex} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title={t("returns.policy.title")} subtitle={t("returns.policy.subtitle")} className="col-span-5">
          <ul className="divide-y divide-slate-100">
            {(t("returns.policy.items", { returnObjects: true }) as Array<{ label: string; desc: string }>).map((p, i) => {
              const paa = policyTogglesState[i] ?? false;
              return (
                <li key={i} className="py-3 flex items-start gap-3 first:pt-0 last:pb-0">
                  <button
                    className={`relative w-9 h-5 rounded-full shrink-0 transition ${paa ? accent.bg : "bg-slate-200"}`}
                    data-testid={`toggle-policy-${i}`}
                    aria-pressed={paa}
                  >
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${paa ? "left-[18px]" : "left-0.5"}`} />
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-slate-800">{p.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{p.desc}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      <Dialog
        open={!!resendDialog}
        onOpenChange={(o) => { if (!o && !resendLabelMut.isPending) setResendDialog(null); }}
      >
        <DialogContent className="max-w-md" data-testid="dialog-resend-return-label">
          <DialogHeader>
            <DialogTitle>{t("returns.dialog.title")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              {t("returns.dialog.body")}
            </p>
            <label className="block text-xs font-medium text-slate-700">
              {t("returns.dialog.recipientLabel")}
              <input
                type="email"
                value={resendRecipient}
                onChange={(e) => { setResendRecipient(e.target.value); if (resendError) setResendError(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") submitResend(); }}
                className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:border-slate-500"
                data-testid="input-resend-return-recipient"
                autoFocus
              />
            </label>
            {resendError && (
              <p className="text-xs text-red-600" data-testid="text-resend-return-error">{resendError}</p>
            )}
            <div className="text-[11px] text-slate-500">
              {t("returns.dialog.audit", { email: resendDialog?.defaultEmail || t("returns.dialog.noEmail") })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setResendDialog(null)}
              disabled={resendLabelMut.isPending}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              data-testid="button-resend-return-cancel"
            >
              {t("returns.dialog.cancel")}
            </button>
            <button
              type="button"
              onClick={submitResend}
              disabled={resendLabelMut.isPending}
              className={`px-3 py-1.5 text-sm rounded text-white disabled:opacity-50 ${accent.bg} hover:brightness-95`}
              data-testid="button-resend-return-confirm"
            >
              {resendLabelMut.isPending ? t("returns.dialog.sending") : t("returns.dialog.send")}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Task #2007 (RR-5) — bulk-bekreftelse-modal med dry-run-aggregat */}
      {bulkConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          data-testid="modal-bulk-confirm"
        >
          <div className="w-full max-w-md rounded-lg bg-white shadow-xl border border-slate-200">
            <div className="px-4 py-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-800">
                {bulkConfirm.action === "approve" ? "Bekreft godkjenn alle" : "Bekreft avvis alle"}
              </h3>
            </div>
            <div className="px-4 py-3 text-[13px] text-slate-700 space-y-2">
              {bulkConfirm.loading && <div data-testid="bulk-confirm-loading">Henter sammendrag …</div>}
              {bulkConfirm.error && (
                <div className="text-rose-700" data-testid="bulk-confirm-error">{bulkConfirm.error}</div>
              )}
              {bulkConfirm.dry && (
                <>
                  <div>
                    <span className="text-slate-500">Saker som påvirkes:</span>{" "}
                    <span className="font-semibold tabular-nums" data-testid="bulk-confirm-targets">{bulkConfirm.dry.targetCount}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Hoppes over:</span>{" "}
                    <span className="font-semibold tabular-nums" data-testid="bulk-confirm-skipped">{bulkConfirm.dry.skippedCount}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Total foreslått refusjon:</span>{" "}
                    <span className="font-semibold tabular-nums" data-testid="bulk-confirm-total">{formatCurrency(bulkConfirm.dry.totalProposedOre)}</span>
                  </div>
                  {bulkConfirm.reason && (
                    <div className="text-[12px] text-slate-500 italic">«{bulkConfirm.reason}»</div>
                  )}
                </>
              )}
            </div>
            <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkConfirm(null)}
                className="text-[12px] px-3 py-1.5 rounded border border-slate-300 hover:bg-slate-50"
                data-testid="btn-bulk-confirm-cancel"
              >Avbryt</button>
              <button
                type="button"
                disabled={!bulkConfirm.dry || bulkMut.isPending || (bulkConfirm.dry?.targetCount ?? 0) === 0}
                onClick={() => bulkMut.mutate({
                  ids: bulkConfirm.ids,
                  action: bulkConfirm.action,
                  reason: bulkConfirm.reason,
                })}
                className={`text-[12px] px-3 py-1.5 rounded text-white disabled:opacity-50 ${
                  bulkConfirm.action === "approve" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"
                }`}
                data-testid="btn-bulk-confirm-run"
              >{bulkMut.isPending ? "Kjører …" : "Bekreft"}</button>
            </div>
          </div>
        </div>
      )}
    </NerveShell>
  );
}
