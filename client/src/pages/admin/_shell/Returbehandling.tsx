import { Fragment, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Donut, Sparkline, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { useOrders, useOrderStats, useWithdrawals, formatNok, formatRelative, fetchJson, type OrderRow } from "@/hooks/useAdminApi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { TrackingTimeline, type TrackingTimelineEvent } from "@/components/admin/TrackingTimeline";
import { EmailNotificationPill } from "@/components/admin/EmailNotificationPill";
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
    return <div className="text-[11px] text-slate-500" data-testid={`tracking-loading-${withdrawalId}`}>Henter sporings­logg…</div>;
  }
  if (q.isError) {
    return <div className="text-[11px] text-rose-600" data-testid={`tracking-error-${withdrawalId}`}>Klarte ikke å hente sporing.</div>;
  }
  const resends = q.data?.resendHistory ?? [];
  return (
    <div className="mt-2 space-y-3">
      {hasTracking && (
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-2">Sporings­logg fra fraktselskap</div>
          <TrackingTimeline
            events={q.data?.events ?? []}
            testIdPrefix={`withdrawal-tracking-${withdrawalId}`}
          />
        </div>
      )}
      {resends.length > 0 && (
        <div data-testid={`panel-resend-history-${withdrawalId}`}>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Returlapp re-sendt</div>
          {(() => {
            const last = resends[0];
            const lastAt = new Date(last.at).toLocaleString("nb-NO", {
              day: "2-digit", month: "2-digit", year: "numeric",
              hour: "2-digit", minute: "2-digit",
            });
            return (
              <div className="text-[11px] text-slate-600" data-testid={`text-resend-summary-${withdrawalId}`}>
                Sendt på nytt {resends.length} gang{resends.length === 1 ? "" : "er"} — sist av{" "}
                <span className="font-medium text-slate-800">{last.adminLabel || "ukjent"}</span> {lastAt}
                {last.recipient ? ` til ${last.recipient}` : ""}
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
                    {at} · {r.adminLabel || "ukjent"}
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

const policyToggles = [
  { label: "Auto-godkjenn under kr 500",          paa: true,  desc: "Lave-risiko refusjoner ferdigbehandles uten manuell sjekk." },
  { label: "Krev bilde-bevis for defekt",         paa: true,  desc: "Kunde må laste opp minst ett bilde før RMA-saken kan opprettes." },
  { label: "Auto-send retur-etikett (PostNord)",  paa: true,  desc: "PostNord-etikett genereres og sendes på e-post når RMA godkjennes." },
  { label: "Refunder ved mottak",                 paa: false, desc: "Pengene returneres så snart pakken er skannet inn på lager." },
  { label: "Bytte-kupong i stedet for refusjon",  paa: false, desc: "Tilby kupong med +10% bonus før refusjon utbetales." },
  { label: "Begrens til 30 dager fra kjøp",       paa: true,  desc: "Hindrer at gamle ordre åpner nye RMA-saker." },
];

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
  rejected:   "neutral",
  refunded:   "ok",
};

const withdrawalStatusLabel: Record<string, string> = {
  pending:    "Mottatt",
  approved:   "Godkjent",
  in_transit: "På vei",
  received:   "Mottatt på lager",
  rejected:   "Avvist",
  refunded:   "Refundert",
};

export default function Returbehandling() {
  const ordersQ = useOrders({ limit: 100 });
  const statsQ = useOrderStats(30);
  const withdrawalsQ = useWithdrawals({ limit: 50 });
  const qc = useQueryClient();
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);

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
      toast({ title: vars.action === "approve" ? "Sak godkjent" : vars.action === "reject" ? "Sak avvist" : "Markert som refundert" });
      setActingId(null);
    },
    onError: (err: Error) => {
      toast({ title: "Kunne ikke utføre handling", description: err.message, variant: "destructive" });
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
      if (data.recipient) parts.push(`Sendt til ${data.recipient}`);
      if (data.attachmentIncluded === false) parts.push("uten PDF-vedlegg");
      toast({ title: "Returlapp-e-post sendt på nytt", description: parts.join(" · ") || undefined });
      setResendDialog(null);
    },
    onError: (err: Error) => {
      toast({ title: "Kunne ikke sende på nytt", description: err.message, variant: "destructive" });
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
      setResendError("Skriv inn en gyldig e-postadresse.");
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
        title: data.retried ? "Fraktlapp bestilt" : "Fraktlapp finnes allerede",
        description: data.isStub ? "Stub-modus aktiv (ingen carrier-nøkler satt)." : undefined,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Kunne ikke bestille fraktlapp", description: err.message, variant: "destructive" });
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
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Returbehandling"]}
      pageTitle="Returbehandling"
      pageSubtitle="RMA-flow fra forespørsel til refusjon — Vipps og Klarna"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-rma">↗ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-rma">+ Ny RMA-sak</button>
        </>
      }
    >
      <StateNote tone="warn" testId="state-disclaimer-rma">
        Angrerett-saker (under) kommer fra withdrawal_requests-tabellen og er koblet til kunde-portalen. Avbrutte ordre (lenger ned) er proxy for retur-volum inntil RMA-tabellen finnes.
      </StateNote>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-section-title-angrerett">Angrerett-saker</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {withdrawalsQ.isSuccess
            ? `${pendingWithdrawals.length} ubehandlede · ${refundedWithdrawals.length} refundert · totalt ${formatNok(totalRefundedBelop)} kr utbetalt.`
            : "Henter angrerett-saker…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="UBEHANDLEDE" value={String(pendingWithdrawals.length)} sub="status: pending" delta={`${withdrawals.length} totalt`} deltaTone="neutral" icon="⏳" />
        <KpiCard accent={accent} label="ÅPNE SAKER" value={String(withdrawals.filter((w) => ["approved", "in_transit", "received"].includes(w.withdrawal.status)).length)} sub="under behandling" delta={`${formatNok(totalProposedBelop)} kr foreslått`} deltaTone="neutral" icon="◑" />
        <KpiCard accent={accent} label="REFUNDERT" value={String(refundedWithdrawals.length)} sub="ferdig utbetalt" delta={`${formatNok(totalRefundedBelop)} kr`} deltaTone="up" icon="$" />
        <KpiCard accent={accent} label="AVVIST" value={String(withdrawals.filter((w) => w.withdrawal.status === "rejected").length)} sub="status: rejected" delta="—" deltaTone="neutral" icon="×" />
      </div>

      <Card title="Angrerett-saker — kunde-initiert" subtitle={`Forbrukertilsynet 14-dagers skjema · ${withdrawals.length} saker hentet`}>
        {withdrawalsQ.isLoading && <StateNote testId="state-withdrawal-loading">Henter angrerett-saker…</StateNote>}
        {withdrawalsQ.isError && <StateNote testId="state-withdrawal-error" tone="warn">Feil: {(withdrawalsQ.error as Error).message}</StateNote>}
        {withdrawalsQ.isSuccess && withdrawals.length === 0 && <StateNote testId="state-withdrawal-empty">Ingen angrerett-saker registrert ennå.</StateNote>}
        {withdrawals.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Mottatt</th>
                <th className="text-left">Kunde</th>
                <th className="text-left">Ordre</th>
                <th className="text-right">Foreslått</th>
                <th className="text-left pl-4">Status</th>
                <th className="text-left">Sporing</th>
                <th className="text-left">Begrunnelse</th>
                <th className="text-right">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {withdrawals.slice(0, 30).map(({ withdrawal: w, order, customer, front, notification }) => {
                const navn = customer ? `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || (customer.email || "—") : (order ? `${order.firstName || ""} ${order.lastName || ""}`.trim() : "—");
                const proposed = w.proposedRefundAmount != null ? Number(w.proposedRefundAmount) : (w.refundAmount != null ? Number(w.refundAmount) : Number(order?.orderValue || 0));
                const isExpanded = actingId === w.id;
                const isPending = w.status === "pending";
                const isApprovedTrack = ["approved", "in_transit", "received"].includes(w.status);
                const busy = actionMut.isPending && actionMut.variables?.id === w.id;
                return (
                  <Fragment key={w.id}>
                    <tr className="border-b border-slate-50 last:border-0" data-testid={`row-withdrawal-${w.id}`}>
                      <td className="py-2.5 text-[11px] text-slate-500">{formatRelative(w.requestedAt)}</td>
                      <td className="text-slate-800 text-[13px]">
                        <div>{navn || "—"}</div>
                        <div className="text-[10px] text-slate-400">{front?.name || ""}</div>
                      </td>
                      <td className="font-mono text-[12px] text-slate-700">{order?.wooOrderId || w.orderId.slice(0, 8)}</td>
                      <td className="text-right font-semibold tabular-nums" data-testid={`text-proposed-${w.id}`}>{formatNok(proposed)}</td>
                      <td className="pl-4"><StatusPill tone={withdrawalStatusTone[w.status] || "neutral"}>{withdrawalStatusLabel[w.status] || w.status}</StatusPill></td>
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
                                Last ned fraktlapp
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
                          <span className="text-rose-600 text-[10px]" data-testid={`text-label-failed-${w.id}`}>Bestilling feilet</span>
                        ) : "—"}
                      </td>
                      <td className="text-slate-600 text-[12px] max-w-[200px] truncate" title={w.reason || ""}>{w.reason || "—"}</td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          onClick={() => setActingId(isExpanded ? null : w.id)}
                          className={`text-[11px] ${accent.text} font-medium hover:underline`}
                          data-testid={`btn-behandle-withdrawal-${w.id}`}
                        >
                          {isExpanded ? "Lukk" : "Behandle"} →
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/50" data-testid={`row-actions-${w.id}`}>
                        <td colSpan={8} className="px-3 py-3">
                          <div className="flex flex-col gap-2 text-[12px]">
                            <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-600">
                              <div><span className="text-slate-400">Foreslått refusjon:</span> <span className="font-semibold tabular-nums">{formatNok(proposed)}</span></div>
                              {w.lineSelections && (
                                <div><span className="text-slate-400">Linjer:</span> {w.lineSelections.reduce((s, l) => s + l.quantity, 0)} stk valgt</div>
                              )}
                              {w.customerPhotoPath && (
                                <div>
                                  <span className="text-slate-400">Bilde-bevis:</span>{" "}
                                  <a href={w.customerPhotoPath} target="_blank" rel="noreferrer" className={`${accent.text} hover:underline`} data-testid={`link-photo-${w.id}`}>åpne</a>
                                </div>
                              )}
                              {w.receivedAt && (
                                <div><span className="text-slate-400">Mottatt på lager:</span> {formatRelative(w.receivedAt)}</div>
                              )}
                              {w.carrierState && (
                                <div><span className="text-slate-400">Frakt-status:</span> {w.carrierState}{w.carrierUpdatedAt ? ` (${formatRelative(w.carrierUpdatedAt)})` : ""}</div>
                              )}
                            </div>
                            {/* Task #615 + #1044 — visuell sporings-tidslinje
                                for retur-pakka og historikk for re-sendinger
                                av returlapp-e-posten. Vi viser panelet selv
                                uten tracking hvis det finnes audit-historikk. */}
                            <WithdrawalDetailPanel withdrawalId={w.id} hasTracking={!!w.trackingNumber} />
                            <div className="flex gap-2 pt-1">
                              {isPending && (
                                <>
                                  <button
                                    disabled={busy}
                                    onClick={() => actionMut.mutate({ id: w.id, action: "approve", refundAmount: proposed })}
                                    className="text-[11px] bg-emerald-600 text-white rounded px-3 py-1.5 hover:bg-emerald-700 disabled:opacity-50"
                                    data-testid={`btn-approve-${w.id}`}
                                  >
                                    {busy ? "…" : "✓ Godkjenn"}
                                  </button>
                                  <button
                                    disabled={busy}
                                    onClick={() => {
                                      const reason = window.prompt("Begrunnelse for avslag (sendes til kunde):");
                                      if (reason) actionMut.mutate({ id: w.id, action: "reject", rejectionReason: reason });
                                    }}
                                    className="text-[11px] border border-slate-300 text-slate-700 rounded px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
                                    data-testid={`btn-reject-${w.id}`}
                                  >
                                    × Avvis
                                  </button>
                                </>
                              )}
                              {isApprovedTrack && (
                                <button
                                  disabled={busy}
                                  onClick={() => actionMut.mutate({ id: w.id, action: "mark_refunded", refundAmount: proposed })}
                                  className="text-[11px] bg-amber-500 text-white rounded px-3 py-1.5 hover:bg-amber-600 disabled:opacity-50"
                                  data-testid={`btn-mark-refunded-${w.id}`}
                                >
                                  {busy ? "…" : "$ Marker som refundert"}
                                </button>
                              )}
                              {(w.status === "refunded" || w.status === "rejected") && (
                                <span className="text-[11px] text-slate-500 italic">Saken er ferdigbehandlet.</span>
                              )}
                              {(w.carrierState === "label_failed" || (!w.trackingNumber && w.status !== "rejected")) && (
                                <button
                                  disabled={retryLabelMut.isPending && retryLabelMut.variables?.id === w.id}
                                  onClick={() => retryLabelMut.mutate({ id: w.id })}
                                  className="text-[11px] border border-blue-300 text-blue-700 rounded px-3 py-1.5 hover:bg-blue-50 disabled:opacity-50"
                                  data-testid={`btn-retry-label-${w.id}`}
                                >
                                  {retryLabelMut.isPending && retryLabelMut.variables?.id === w.id ? "Bestiller…" : "Hent ny fraktlapp"}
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
                                  {resendLabelMut.isPending && resendLabelMut.variables?.id === w.id ? "Sender…" : "✉ Send returlapp på nytt"}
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
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Avbrutte ordre-saker</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {ordersQ.isSuccess
            ? `${cancelled.length} avbrutte ordre i nyeste ${all.length} · totalt ${formatNok(totalAvbruttBelop)} kr.`
            : "Henter ordre…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AVBRUTTE ORDRE"  value={String(cancelled.length)} sub={`av ${all.length} hentet`} delta={stats ? `${stats.cancelledOrders} totalt 30d` : "—"} deltaTone="down" icon="↶" />
        <KpiCard accent={accent} label="AVBRUTT-BELØP"   value={`${Math.round(totalAvbruttBelop / 1000)}k`} sub="NOK · sum"             delta="utvalg-data" deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label="FEILEDE ORDRE"   value={stats ? String(stats.failedOrders) : "—"} sub="status: failed"          delta={stats && stats.totalOrders > 0 ? `${Math.round((stats.failedOrders / stats.totalOrders) * 100)}%` : "—"} deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="GJ.SNITT-ORDREVERDI" value={stats ? formatNok(stats.averageOrderValue) : "—"} sub="snitt 30 d" delta="ref" deltaTone="neutral" icon="◔" />
      </div>

      <AiInsightRow
        items={[
          { tone: cancelled.length > 0 ? "advarsel" : "advarsel", label: "AVBRUDD",
            text: `${cancelled.length} avbrutte ordre i utvalget`,
            sub: ordersQ.isError ? `Feil: ${(ordersQ.error as Error).message}` : "Bygg returer-tabell for å skille mellom kunde-angre og leverings-feil.",
            onClick: goto("ordre"), testId: "ai-rma-0" },
          { tone: stats && stats.failedOrders > 0 ? "kritisk" : "advarsel", label: "FEILEDE",
            text: stats ? `${stats.failedOrders} feilede ordre siste 30d` : "Henter…",
            sub: "Sjekk Vipps/Klarna-webhooks om feilraten øker.",
            onClick: goto("svindel"), testId: "ai-rma-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Avbrutte ordre" subtitle={`${cancelled.length} saker — sortert nyeste først`} className="col-span-7">
          {ordersQ.isLoading && <StateNote testId="state-rma-loading">Henter ordre…</StateNote>}
          {ordersQ.isError && <StateNote testId="state-rma-error" tone="warn">Feil: {(ordersQ.error as Error).message}</StateNote>}
          {ordersQ.isSuccess && cancelled.length === 0 && <StateNote testId="state-rma-empty">Ingen avbrutte ordre i utvalget.</StateNote>}
          {cancelled.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Ordre</th>
                  <th className="text-left">Kunde</th>
                  <th className="text-left">Kanal</th>
                  <th className="text-right">Beløp</th>
                  <th className="text-left pl-4">Status</th>
                  <th className="text-right">Tid</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {cancelled.slice(0, 20).map((o) => (
                  <tr key={o.id} className="border-b border-slate-50 last:border-0" data-testid={`row-rma-${o.id}`}>
                    <td className="py-2.5 font-mono text-[12px] text-slate-700">{o.orderNumber || o.id.slice(0, 8)}</td>
                    <td className="text-slate-800 text-[13px]">{ordreLabel(o)}</td>
                    <td className="text-slate-600 text-[12px]">{o.source || "—"}</td>
                    <td className="text-right font-semibold tabular-nums">{formatNok(Number(o.orderValue || 0))}</td>
                    <td className="pl-4"><StatusPill tone={cancelStatusTone[o.status] || "neutral"}>{o.status}</StatusPill></td>
                    <td className="text-right text-[11px] text-slate-500">{formatRelative(o.createdAt)}</td>
                    <td className="text-right">
                      <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-behandle-${o.id}`}>Behandle →</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Status-fordeling" subtitle={`${cancelled.length} avbrutte i utvalget`} className="col-span-5">
          {cancelByStatus.length === 0 ? (
            <StateNote testId="state-status-empty">Ingen data.</StateNote>
          ) : (
            <div className="flex items-center gap-6">
              <Donut value={cancelled.length > 0 ? Math.round(((cancelByStatus.find((x) => x[0] === "cancelled")?.[1] || 0) / cancelled.length) * 100) : 0} label={String(cancelled.length)} sub="AVBRUTT" color={accent.hex} />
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
        <Card title="Topp-kunder etter avbrudd" subtitle="I utvalget" className="col-span-7">
          {cancelByCustomer.length === 0 ? (
            <StateNote testId="state-cust-empty">Ingen avbrudd å fordele.</StateNote>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Kunde</th>
                  <th className="text-right">Avbrudd</th>
                  <th className="text-right">Andel</th>
                  <th className="text-right">Trend (visualisering)</th>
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

        <Card title="RMA-policy (ikke koblet)" subtitle="Visuell — backend mangler" className="col-span-5">
          <ul className="divide-y divide-slate-100">
            {policyToggles.map((p, i) => (
              <li key={i} className="py-3 flex items-start gap-3 first:pt-0 last:pb-0">
                <button
                  className={`relative w-9 h-5 rounded-full shrink-0 transition ${p.paa ? accent.bg : "bg-slate-200"}`}
                  data-testid={`toggle-policy-${i}`}
                  aria-pressed={p.paa}
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${p.paa ? "left-[18px]" : "left-0.5"}`} />
                </button>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium text-slate-800">{p.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{p.desc}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Dialog
        open={!!resendDialog}
        onOpenChange={(o) => { if (!o && !resendLabelMut.isPending) setResendDialog(null); }}
      >
        <DialogContent className="max-w-md" data-testid="dialog-resend-return-label">
          <DialogHeader>
            <DialogTitle>Send returlapp på nytt</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Bekreft mottaker. Endrer du adressen sendes returlappen til den nye adressen i stedet, men kundens lagrede e-post oppdateres ikke.
            </p>
            <label className="block text-xs font-medium text-slate-700">
              Mottaker-e-post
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
              Audit-loggføres. Standard er kundens e-post ({resendDialog?.defaultEmail || "ingen"}).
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
              Avbryt
            </button>
            <button
              type="button"
              onClick={submitResend}
              disabled={resendLabelMut.isPending}
              className={`px-3 py-1.5 text-sm rounded text-white disabled:opacity-50 ${accent.bg} hover:brightness-95`}
              data-testid="button-resend-return-confirm"
            >
              {resendLabelMut.isPending ? "Sender…" : "Send på nytt"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </NerveShell>
  );
}
