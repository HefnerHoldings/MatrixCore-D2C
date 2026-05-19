import { Fragment, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, markedNav, KpiCard, Card, ACCENTS } from "../shared/_shell";
import { AdminEmptyState } from "../shared/_states";
import { useToast } from "@/hooks/use-toast";
import {
  adminModulesApi,
  type AffiliatePartnerWithConfig,
  type AffiliateCommissionRow,
  type AffiliatePayoutRow,
  type AffiliatePartnerConfigRow,
  type AdminAuditLogRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;
const nav = markedNav("affiliates");

const STATUS_LABEL: Record<string, string> = {
  open: "Åpen",
  included: "Inkludert",
  paid: "Utbetalt",
  void: "Annullert",
  draft: "Kladd",
  pending: "Venter",
};

const STATUS_PILL: Record<string, string> = {
  open: "bg-amber-100 text-amber-800",
  included: "bg-blue-100 text-blue-800",
  paid: "bg-emerald-100 text-emerald-700",
  void: "bg-stone-200 text-stone-600",
  draft: "bg-stone-100 text-stone-700",
  pending: "bg-amber-100 text-amber-800",
};

function fromOreToNok(ore: number | null | undefined): string {
  const n = (ore ?? 0) / 100;
  return n.toLocaleString("nb-NO", { style: "currency", currency: "NOK", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function bpsToPct(bps: number): string {
  return `${(bps / 100).toFixed(2)} %`;
}

function thisMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

type AffiliatesTab = "partners" | "review";

export default function Affiliates() {
  const partnersQ = useQuery({
    queryKey: ["/api/admin/affiliates/partners"],
    queryFn: () => adminModulesApi.affiliatePartners(),
  });
  const [selectedPartner, setSelectedPartner] = useState<string | null>(null);
  const [period, setPeriod] = useState<string>(thisMonth());
  const [tab, setTab] = useState<AffiliatesTab>("partners");
  const partners = partnersQ.data?.rows ?? [];

  // Task #2121 — flagged-køen for hele admin (alle partnere) så vi får
  // et badge-tall på fanen og en samlet liste.
  const reviewQueueQ = useQuery({
    queryKey: ["/api/admin/affiliates/commissions", { reviewState: "pending_review" }],
    queryFn: () => adminModulesApi.affiliateCommissions({ reviewState: "pending_review", limit: 200 }),
    refetchInterval: 30_000,
  });
  const reviewCount = reviewQueueQ.data?.rows.length ?? 0;

  // Velg første partner automatisk når data laster.
  useEffect(() => {
    if (!selectedPartner && partners.length > 0) {
      setSelectedPartner(partners[0].id);
    }
  }, [partners, selectedPartner]);

  const commissionsQ = useQuery({
    queryKey: ["/api/admin/affiliates/commissions", { partnerId: selectedPartner, period }],
    queryFn: () => adminModulesApi.affiliateCommissions({ partnerId: selectedPartner ?? undefined, period }),
    enabled: !!selectedPartner,
  });
  const payoutsQ = useQuery({
    queryKey: ["/api/admin/affiliates/payouts", { partnerId: selectedPartner }],
    queryFn: () => adminModulesApi.affiliatePayouts({ partnerId: selectedPartner ?? undefined }),
    enabled: !!selectedPartner,
  });

  const selectedPartnerObj = useMemo(
    () => partners.find((p) => p.id === selectedPartner) ?? null,
    [partners, selectedPartner],
  );

  // Aggregater for KPI-kort på toppen. Task #2117 — `pending` og
  // `approved` (postback-statuser) regnes som "åpne" / utbetalbare,
  // mens `flagged` venter på manuell gjennomgang og holdes utenfor.
  const totalsAll = useMemo(() => {
    const totals = { open: 0, included: 0, paid: 0, flagged: 0, count: 0 };
    for (const c of commissionsQ.data?.rows ?? []) {
      totals.count += 1;
      if (c.status === "open" || c.status === "pending" || c.status === "approved") totals.open += c.commissionAmountOre;
      else if (c.status === "included") totals.included += c.commissionAmountOre;
      else if (c.status === "paid") totals.paid += c.commissionAmountOre;
      else if (c.status === "flagged") totals.flagged += c.commissionAmountOre;
    }
    return totals;
  }, [commissionsQ.data]);

  return (
    <NerveShell
      brand="MatrixCore"
      productName="Affiliates"
      pageCrumbs={["Marked", "Affiliates"]}
      pageTitle="Affiliate-utbetalinger"
      pageSubtitle="Provisjon per partner, fakturagrunnlag og utbetalingsstatus"
      nav={nav}
      activeHub="marked"
      accent={accent}
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <KpiCard accent={accent} label="Partnere" value={String(partners.length)} testId="kpi-affiliate-partners" />
          <KpiCard accent={accent} label={"Åpen kommisjon (måned)"} value={fromOreToNok(totalsAll.open)} testId="kpi-affiliate-open" />
          <KpiCard accent={accent} label="Inkludert i utbetaling" value={fromOreToNok(totalsAll.included)} testId="kpi-affiliate-included" />
          <KpiCard accent={accent} label={"Utbetalt (måned)"} value={fromOreToNok(totalsAll.paid)} testId="kpi-affiliate-paid" />
        </div>

        <div className="flex items-center gap-2 border-b border-stone-200">
          <button
            type="button"
            onClick={() => setTab("partners")}
            className={`px-4 py-2 text-sm border-b-2 -mb-px ${tab === "partners" ? "border-pink-700 text-pink-800 font-medium" : "border-transparent text-stone-500 hover:text-stone-700"}`}
            data-testid="tab-affiliates-partners"
          >
            Partnere og utbetalinger
          </button>
          <button
            type="button"
            onClick={() => setTab("review")}
            className={`px-4 py-2 text-sm border-b-2 -mb-px flex items-center gap-2 ${tab === "review" ? "border-pink-700 text-pink-800 font-medium" : "border-transparent text-stone-500 hover:text-stone-700"}`}
            data-testid="tab-affiliates-review"
          >
            Til gjennomgang
            {reviewCount > 0 && (
              <span
                className="inline-flex items-center justify-center text-[10px] font-semibold bg-amber-200 text-amber-900 rounded-full min-w-[20px] h-5 px-1.5"
                data-testid="badge-review-count"
              >
                {reviewCount}
              </span>
            )}
          </button>
        </div>

        {tab === "review" && (
          <ReviewQueueCard
            rows={reviewQueueQ.data?.rows ?? []}
            loading={reviewQueueQ.isLoading}
            onChanged={() => reviewQueueQ.refetch()}
          />
        )}

        {tab === "partners" && (
        <>
        <Card title="Partnere">
          {partners.length === 0 && !partnersQ.isLoading ? (
            <AdminEmptyState pageKey="Affiliates" testIdPrefix="empty-state-no-partners" />
          ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-stone-500">
                <tr>
                  <th className="text-left py-2 px-3">Navn</th>
                  <th className="text-left py-2 px-3">UTM-kilder</th>
                  <th className="text-left py-2 px-3">Provisjon</th>
                  <th className="text-left py-2 px-3">Utbetalingstype</th>
                  <th className="text-left py-2 px-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {partners.map((p) => {
                  const isActive = selectedPartner === p.id;
                  return (
                    <tr
                      key={p.id}
                      className={isActive ? "bg-pink-50/40" : "hover:bg-stone-50"}
                      data-testid={`row-partner-${p.id}`}
                    >
                      <td className="py-2 px-3 font-medium">{p.name}</td>
                      <td className="py-2 px-3 text-xs text-stone-500">
                        {(p.utmSources ?? []).join(", ") || <span className="italic">ingen</span>}
                      </td>
                      <td className="py-2 px-3 text-xs">
                        {p.config ? bpsToPct(p.config.commissionRateBps) : <span className="italic text-stone-400">10 % (default)</span>}
                      </td>
                      <td className="py-2 px-3 text-xs">
                        {p.config?.payoutKind ? (
                          <span>
                            {p.config.payoutKind === "company" && "Selskap (org.nr)"}
                            {p.config.payoutKind === "individual" && "Privat (personnr)"}
                            {p.config.payoutKind === "external" && "Ekstern faktura"}
                          </span>
                        ) : (
                          <span className="italic text-stone-400">ikke satt</span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          className="text-xs text-pink-700 hover:underline"
                          onClick={() => setSelectedPartner(p.id)}
                          data-testid={`button-select-partner-${p.id}`}
                        >
                          {isActive ? "Valgt" : "Velg"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
        </Card>

        {selectedPartnerObj && (
          <PartnerConfigCard partner={selectedPartnerObj} onSaved={() => partnersQ.refetch()} />
        )}

        {selectedPartnerObj && (
          <CommissionsCard
            partnerName={selectedPartnerObj.name}
            partnerId={selectedPartnerObj.id}
            period={period}
            onPeriodChange={setPeriod}
            rows={commissionsQ.data?.rows ?? []}
            loading={commissionsQ.isLoading}
            onPayoutCreated={() => {
              commissionsQ.refetch();
              payoutsQ.refetch();
            }}
          />
        )}

        {selectedPartnerObj && (
          <PayoutsCard
            partnerId={selectedPartnerObj.id}
            rows={payoutsQ.data?.rows ?? []}
            loading={payoutsQ.isLoading}
            onChanged={() => {
              payoutsQ.refetch();
              commissionsQ.refetch();
            }}
          />
        )}
        </>
        )}
      </div>
    </NerveShell>
  );
}

// Task #2121 — "Til gjennomgang"-fane: lister kommisjoner med
// `reviewState=pending_review` på tvers av alle partnere, viser
// fraud-flaggene som badges og lar admin klarere/avvise med audit-spor.
function ReviewQueueCard({
  rows,
  loading,
  onChanged,
}: {
  rows: AffiliateCommissionRow[];
  loading: boolean;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState<string | null>(null);
  const review = useMutation({
    mutationFn: (args: { id: string; action: "clear" | "reject"; note?: string }) =>
      adminModulesApi.reviewAffiliateCommission(args.id, { action: args.action, note: args.note }),
    onSuccess: (_res, vars) => {
      toast({
        title: vars.action === "clear" ? "Klarert" : "Avvist",
        description: vars.action === "clear" ? "Kommisjonen kan nå inkluderes i utbetaling." : "Kommisjonen er annullert.",
      });
      onChanged();
      qc.invalidateQueries({ queryKey: ["/api/admin/affiliates/commissions"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/affiliates/payouts"] });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke oppdatere", description: e.message, variant: "destructive" }),
  });

  return (
    <Card title={`Flagged kommisjoner — venter på gjennomgang (${rows.length})`}>
      {!loading && rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-stone-500" data-testid="text-no-review-items">
          Ingen flagged kommisjoner akkurat nå. Postback-pipelinen flagger automatisk hvis
          fraud-score går over terskelen (egen-IP, ingen visninger, høy konv-rate).
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-stone-500">
              <tr>
                <th className="text-left py-2 px-3">Partner</th>
                <th className="text-left py-2 px-3">Periode</th>
                <th className="text-right py-2 px-3">Provisjon</th>
                <th className="text-left py-2 px-3">Fraud-score</th>
                <th className="text-left py-2 px-3">Flagg</th>
                <th className="text-left py-2 px-3">Klikk-IP</th>
                <th className="text-left py-2 px-3">Ekstern-id</th>
                <th className="text-left py-2 px-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {loading && (
                <tr><td colSpan={8} className="py-6 text-center text-xs text-stone-500" data-testid="text-review-loading">Laster…</td></tr>
              )}
              {rows.map((r) => {
                const isOpen = expanded === r.id;
                const score = r.fraudScore ?? 0;
                const flags = r.fraudFlags ?? [];
                const scorePill = score >= 70
                  ? "bg-red-100 text-red-800"
                  : score >= 40
                    ? "bg-amber-100 text-amber-800"
                    : "bg-stone-100 text-stone-700";
                return (
                  <Fragment key={r.id}>
                    <tr data-testid={`row-review-${r.id}`}>
                      <td className="py-2 px-3 text-xs">
                        <div className="font-medium text-stone-800">{r.partnerName ?? "—"}</div>
                        <div className="text-[10px] text-stone-500 font-mono">Ordre {r.orderId ? `${r.orderId.slice(0, 8)}…` : "—"}</div>
                      </td>
                      <td className="py-2 px-3 text-xs">{r.periodYearMonth}</td>
                      <td className="py-2 px-3 text-right text-sm font-medium" data-testid={`text-review-amount-${r.id}`}>
                        {fromOreToNok(r.commissionAmountOre)}
                      </td>
                      <td className="py-2 px-3">
                        <span className={`inline-block text-[11px] px-2 py-0.5 rounded font-medium ${scorePill}`} data-testid={`text-fraud-score-${r.id}`}>
                          {score}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex flex-wrap gap-1" data-testid={`list-fraud-flags-${r.id}`}>
                          {flags.length === 0 ? (
                            <span className="text-[11px] text-stone-400 italic">ingen</span>
                          ) : flags.map((f) => (
                            <span
                              key={f}
                              className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200"
                              data-testid={`badge-fraud-flag-${r.id}-${f}`}
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-xs font-mono text-stone-700" data-testid={`text-click-ip-${r.id}`}>
                        {r.clickIp ?? <span className="text-stone-400 italic">—</span>}
                      </td>
                      <td className="py-2 px-3 text-xs font-mono text-stone-700" data-testid={`text-external-id-${r.id}`}>
                        {r.externalConversionId ?? <span className="text-stone-400 italic">—</span>}
                      </td>
                      <td className="py-2 px-3 space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={review.isPending}
                          onClick={() => review.mutate({ id: r.id, action: "clear" })}
                          className="text-[11px] bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 text-white px-2 py-1 rounded"
                          data-testid={`button-clear-commission-${r.id}`}
                        >
                          Klarér
                        </button>
                        <button
                          type="button"
                          disabled={review.isPending}
                          onClick={() => {
                            if (window.confirm("Avvise denne kommisjonen? Den vil bli markert som annullert.")) {
                              review.mutate({ id: r.id, action: "reject" });
                            }
                          }}
                          className="text-[11px] bg-red-700 hover:bg-red-800 disabled:bg-stone-300 text-white px-2 py-1 rounded"
                          data-testid={`button-reject-commission-${r.id}`}
                        >
                          Avvis
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : r.id)}
                          className="text-[11px] text-pink-700 hover:underline"
                          data-testid={`button-toggle-history-${r.id}`}
                        >
                          {isOpen ? "Skjul historikk" : "Vis historikk"}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr data-testid={`row-history-${r.id}`}>
                        <td colSpan={8} className="bg-stone-50 px-3 py-3">
                          <CommissionAuditHistory commissionId={r.id} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function CommissionAuditHistory({ commissionId }: { commissionId: string }) {
  const q = useQuery({
    queryKey: ["/api/admin/audit-logs", { entityType: "affiliate_commission", entityId: commissionId }],
    queryFn: () => adminModulesApi.affiliateCommissionAuditLogs(commissionId),
  });
  if (q.isLoading) {
    return <div className="text-xs text-stone-500" data-testid={`text-history-loading-${commissionId}`}>Laster historikk…</div>;
  }
  const logs = q.data?.logs ?? [];
  if (logs.length === 0) {
    return <div className="text-xs text-stone-500 italic" data-testid={`text-history-empty-${commissionId}`}>Ingen tidligere handlinger registrert.</div>;
  }
  return (
    <ol className="space-y-1.5 text-xs" data-testid={`list-history-${commissionId}`}>
      {logs.map((log) => (
        <AuditEntry key={log.id} log={log} />
      ))}
    </ol>
  );
}

function AuditEntry({ log }: { log: AdminAuditLogRow }) {
  const when = new Date(log.createdAt).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  const who = log.adminDisplayName || log.adminUsername || `${log.adminUser.slice(0, 8)}…`;
  const details = log.details ?? {};
  const note = typeof details.note === "string" ? details.note : null;
  const prev = typeof details.previousReviewState === "string" ? details.previousReviewState : null;
  const next = typeof details.nextReviewState === "string" ? details.nextReviewState : null;
  return (
    <li className="border-l-2 border-stone-300 pl-3" data-testid={`item-history-${log.id}`}>
      <div className="text-stone-700">
        <span className="font-mono text-[10px] text-stone-500">{when}</span>{" "}
        <span className="font-medium">{log.action}</span>{" "}
        <span className="text-stone-500">av {who}</span>
      </div>
      {(prev || next) && (
        <div className="text-[11px] text-stone-500">
          Status: {prev ?? "?"} → {next ?? "?"}
        </div>
      )}
      {note && <div className="text-[11px] text-stone-600 italic">«{note}»</div>}
    </li>
  );
}

// --- Partner-konfig (provisjon, mottakerinfo, org.nr/personnr) ---
function PartnerConfigCard({ partner, onSaved }: { partner: AffiliatePartnerWithConfig; onSaved: () => void }) {
  const { toast } = useToast();
  const cfg = partner.config;
  const [rateBps, setRateBps] = useState(cfg?.commissionRateBps ?? 1000);
  const [payoutKind, setPayoutKind] = useState<AffiliatePartnerConfigRow["payoutKind"]>(cfg?.payoutKind ?? "company");
  const [recipientName, setRecipientName] = useState(cfg?.recipientName ?? partner.name);
  const [orgNumber, setOrgNumber] = useState(cfg?.orgNumber ?? "");
  const [personalNumber, setPersonalNumber] = useState(cfg?.personalNumber ?? "");
  const [bankAccount, setBankAccount] = useState(cfg?.bankAccount ?? "");
  const [notes, setNotes] = useState(cfg?.notes ?? "");

  // Reset felt-tilstand når valgt partner endres så vi ikke viser stale verdier.
  useEffect(() => {
    setRateBps(partner.config?.commissionRateBps ?? 1000);
    setPayoutKind(partner.config?.payoutKind ?? "company");
    setRecipientName(partner.config?.recipientName ?? partner.name);
    setOrgNumber(partner.config?.orgNumber ?? "");
    setPersonalNumber(partner.config?.personalNumber ?? "");
    setBankAccount(partner.config?.bankAccount ?? "");
    setNotes(partner.config?.notes ?? "");
  }, [partner.id, partner.config, partner.name]);

  const save = useMutation({
    mutationFn: () =>
      adminModulesApi.updateAffiliateConfig(partner.id, {
        commissionRateBps: rateBps,
        payoutKind,
        recipientName: recipientName || null,
        orgNumber: orgNumber || null,
        personalNumber: personalNumber || null,
        bankAccount: bankAccount || null,
        notes: notes || null,
      }),
    onSuccess: () => {
      toast({ title: "Lagret", description: `Provisjon og utbetalings-info for ${partner.name} er oppdatert.` });
      onSaved();
    },
    onError: (e: Error) => toast({ title: "Kunne ikke lagre", description: e.message, variant: "destructive" }),
  });

  return (
    <Card title={`Konfig — ${partner.name}`}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div>
          <label className="text-[11px] uppercase tracking-wider text-stone-500">Provisjonssats (bps)</label>
          <input
            type="number"
            min={0}
            max={10000}
            value={rateBps}
            onChange={(e) => setRateBps(Number.parseInt(e.target.value, 10) || 0)}
            className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-2"
            data-testid="input-config-rate"
          />
          <p className="mt-1 text-[11px] text-stone-500">{bpsToPct(rateBps)} av ordreverdi</p>
        </div>
        <div>
          <label className="text-[11px] uppercase tracking-wider text-stone-500">Utbetalingstype</label>
          <select
            value={payoutKind}
            onChange={(e) => setPayoutKind(e.target.value as AffiliatePartnerConfigRow["payoutKind"])}
            className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-2"
            data-testid="select-payout-kind"
          >
            <option value="company">{"Selskap (faktura mot org.nr)"}</option>
            <option value="individual">Privat (personnr)</option>
            <option value="external">{"Ekstern faktura (sender selv)"}</option>
          </select>
        </div>
        <div>
          <label className="text-[11px] uppercase tracking-wider text-stone-500">Mottakernavn</label>
          <input
            value={recipientName ?? ""}
            onChange={(e) => setRecipientName(e.target.value)}
            className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-2"
            data-testid="input-config-recipient"
          />
        </div>
        {payoutKind === "company" && (
          <div>
            <label className="text-[11px] uppercase tracking-wider text-stone-500">Organisasjonsnummer</label>
            <input
              value={orgNumber ?? ""}
              onChange={(e) => setOrgNumber(e.target.value)}
              placeholder="9 siffer"
              maxLength={20}
              className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-2"
              data-testid="input-config-orgnumber"
            />
          </div>
        )}
        {payoutKind === "individual" && (
          <div>
            <label className="text-[11px] uppercase tracking-wider text-stone-500">Personnummer (kun siste 11 siffer lagres)</label>
            <input
              value={personalNumber ?? ""}
              onChange={(e) => setPersonalNumber(e.target.value)}
              placeholder="11 siffer"
              maxLength={11}
              className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-2"
              data-testid="input-config-personnumber"
            />
            <p className="mt-1 text-[11px] text-amber-700">Behandles iht. GDPR — kun synlig for autoriserte admins.</p>
          </div>
        )}
        <div className="md:col-span-2">
          <label className="text-[11px] uppercase tracking-wider text-stone-500">Bankkontonummer</label>
          <input
            value={bankAccount ?? ""}
            onChange={(e) => setBankAccount(e.target.value)}
            placeholder="11 siffer"
            className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-2"
            data-testid="input-config-bank"
          />
        </div>
        <div className="md:col-span-2">
          <label className="text-[11px] uppercase tracking-wider text-stone-500">Notater</label>
          <textarea
            value={notes ?? ""}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-2 min-h-[60px]"
            data-testid="input-config-notes"
          />
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="text-sm bg-pink-700 hover:bg-pink-800 disabled:bg-stone-300 text-white px-4 py-2 rounded-md"
          data-testid="button-save-config"
        >
          {save.isPending ? "Lagrer…" : "Lagre konfig"}
        </button>
      </div>
    </Card>
  );
}

// --- Kommisjons-tabell + opprett utbetaling ---
function CommissionsCard({
  partnerName, partnerId, period, onPeriodChange, rows, loading, onPayoutCreated,
}: {
  partnerName: string;
  partnerId: string;
  period: string;
  onPeriodChange: (p: string) => void;
  rows: AffiliateCommissionRow[];
  loading: boolean;
  onPayoutCreated: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const create = useMutation({
    mutationFn: () =>
      adminModulesApi.createAffiliatePayout({
        partnerId,
        period,
        invoiceNumber: invoiceNumber || undefined,
        notes: notes || undefined,
      }),
    onSuccess: (res) => {
      toast({ title: "Utbetaling opprettet", description: `${res.included} kommisjoner inkludert.` });
      setInvoiceNumber("");
      setNotes("");
      onPayoutCreated();
    },
    onError: (e: Error) => toast({ title: "Kunne ikke opprette utbetaling", description: e.message, variant: "destructive" }),
  });
  // Task #2117 — utbetalbare = `open` (legacy) + `pending`/`approved`
  // (postback-pipeline). `flagged` holdes utenfor til admin har klarert.
  const openCount = rows.filter((r) => r.status === "open" || r.status === "pending" || r.status === "approved").length;

  return (
    <Card title={`Kommisjoner — ${partnerName}`}>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div>
          <label className="text-[11px] uppercase tracking-wider text-stone-500">Periode</label>
          <input
            type="month"
            value={period}
            onChange={(e) => onPeriodChange(e.target.value)}
            className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-1.5"
            data-testid="input-commission-period"
          />
        </div>
        <div className="flex-1 min-w-[180px]">
          <label className="text-[11px] uppercase tracking-wider text-stone-500">Fakturanummer (valgfri)</label>
          <input
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
            className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-1.5"
            data-testid="input-payout-invoice"
          />
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="text-[11px] uppercase tracking-wider text-stone-500">Notat</label>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-1.5"
            data-testid="input-payout-notes"
          />
        </div>
        <button
          type="button"
          disabled={openCount === 0 || create.isPending}
          onClick={() => create.mutate()}
          className="text-sm bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 text-white px-4 py-2 rounded-md"
          data-testid="button-create-payout"
        >
          {create.isPending ? "Lager…" : t("affiliates.lagUtbetalingAapne", { period: period, openCount: openCount })}
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-stone-500">
            <tr>
              <th className="text-left py-2 px-3">Ordre</th>
              <th className="text-left py-2 px-3">Periode</th>
              <th className="text-right py-2 px-3">Ordreverdi</th>
              <th className="text-right py-2 px-3">Provisjon</th>
              <th className="text-left py-2 px-3">Sats</th>
              <th className="text-left py-2 px-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {loading && <tr><td colSpan={6} className="py-6 text-center text-xs text-stone-500" data-testid="text-commissions-loading">Laster…</td></tr>}
            {!loading && rows.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-xs text-stone-500" data-testid="text-no-commissions">Ingen kommisjoner i denne perioden.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} data-testid={`row-commission-${r.id}`}>
                <td className="py-2 px-3 text-xs font-mono text-stone-700">{r.orderId.slice(0, 8)}…</td>
                <td className="py-2 px-3 text-xs">{r.periodYearMonth}</td>
                <td className="py-2 px-3 text-right text-xs">{fromOreToNok(r.orderTotalAmount)}</td>
                <td className="py-2 px-3 text-right text-sm font-medium" data-testid={`text-commission-amount-${r.id}`}>{fromOreToNok(r.commissionAmountOre)}</td>
                <td className="py-2 px-3 text-xs">{bpsToPct(r.rateBps)}</td>
                <td className="py-2 px-3">
                  <span className={`inline-block text-[11px] px-2 py-0.5 rounded ${STATUS_PILL[r.status] ?? "bg-stone-100"}`} data-testid={`status-commission-${r.id}`}>
                    {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// --- Utbetalings-tabell + status-handlinger (paid/void) ---
function PayoutsCard({ partnerId, rows, loading, onChanged }: { partnerId: string; rows: AffiliatePayoutRow[]; loading: boolean; onChanged: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const updateStatus = useMutation({
    mutationFn: (args: { id: string; status: "paid" | "void" | "pending" }) =>
      adminModulesApi.updateAffiliatePayout(args.id, { status: args.status }),
    onSuccess: (_, vars) => {
      toast({ title: "Status oppdatert", description: vars.status === "paid" ? "Markert som utbetalt." : vars.status === "void" ? "Annullert." : "Satt til venter." });
      onChanged();
      qc.invalidateQueries({ queryKey: ["/api/admin/affiliates/partners"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  return (
    <Card title="Utbetalinger">
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-stone-500">
            <tr>
              <th className="text-left py-2 px-3">Periode</th>
              <th className="text-left py-2 px-3">Mottaker</th>
              <th className="text-left py-2 px-3">Type</th>
              <th className="text-left py-2 px-3">{"Faktura"}</th>
              <th className="text-right py-2 px-3">Antall</th>
              <th className="text-right py-2 px-3">{"Beløp"}</th>
              <th className="text-left py-2 px-3">Status</th>
              <th className="text-left py-2 px-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {loading && <tr><td colSpan={8} className="py-6 text-center text-xs text-stone-500" data-testid="text-payouts-loading">Laster…</td></tr>}
            {!loading && rows.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-xs text-stone-500" data-testid="text-no-payouts">{"Ingen utbetalinger ennå."}</td></tr>}
            {rows.map((p) => (
              <tr key={p.id} data-testid={`row-payout-${p.id}`}>
                <td className="py-2 px-3 text-xs">{p.periodYearMonth}</td>
                <td className="py-2 px-3 text-xs">
                  <div>{p.recipientName ?? "—"}</div>
                  {p.orgNumber && <div className="text-[10px] text-stone-500">Org: {p.orgNumber}</div>}
                  {p.personalNumber && <div className="text-[10px] text-stone-500">Pers: {p.personalNumber.slice(0, 6)}…</div>}
                </td>
                <td className="py-2 px-3 text-xs">
                  {p.payoutKind === "company" && "Selskap"}
                  {p.payoutKind === "individual" && "Privat"}
                  {p.payoutKind === "external" && "Ekstern"}
                </td>
                <td className="py-2 px-3 text-xs">{p.invoiceNumber ?? "—"}</td>
                <td className="py-2 px-3 text-right text-xs">{p.commissionCount}</td>
                <td className="py-2 px-3 text-right text-sm font-medium" data-testid={`text-payout-amount-${p.id}`}>{fromOreToNok(p.amountOre)}</td>
                <td className="py-2 px-3">
                  <span className={`inline-block text-[11px] px-2 py-0.5 rounded ${STATUS_PILL[p.status] ?? "bg-stone-100"}`} data-testid={`status-payout-${p.id}`}>
                    {STATUS_LABEL[p.status] ?? p.status}
                  </span>
                </td>
                <td className="py-2 px-3 space-x-2">
                  {p.status !== "paid" && p.status !== "void" && (
                    <button
                      type="button"
                      onClick={() => updateStatus.mutate({ id: p.id, status: "paid" })}
                      className="text-[11px] text-emerald-700 hover:underline"
                      data-testid={`button-mark-paid-${p.id}`}
                    >Marker betalt</button>
                  )}
                  {p.status !== "void" && p.status !== "paid" && (
                    <button
                      type="button"
                      onClick={() => updateStatus.mutate({ id: p.id, status: "void" })}
                      className="text-[11px] text-stone-500 hover:underline"
                      data-testid={`button-void-payout-${p.id}`}
                    >Annullér</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
