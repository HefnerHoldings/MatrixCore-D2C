// Task #486 — Plattform-fakturering (super-admin).
// Viser plan-katalog (Start/Vekst/Skala), per-front abonnement + nåværende
// forbruk + estimert faktura, plattform-faktura-historikk, og knapper for
// «Generer fakturaer nå» og «Kjør kvote-sjekk nå».
//
// All trafikk går via /api/admin/tenant-billing/* (krever requireAdmin;
// skrive-handlinger og oversikt over alle fronter krever requireSuperAdmin).
import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, KpiCard, NerveShell, StatusPill, matrixcoreNav } from "./_shell";
import { useAdminMe } from "@/hooks/useAdminMe";
import { AdminEmptyState } from "./_states";
import { FrontUsageHistoryChart } from "@/components/admin/FrontUsageHistoryChart";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

type Metric = "orders" | "emails" | "sms" | "ai_tokens" | "storage_mb" | "webhook_events" | "workflow_runs" | "api_rate_per_min" | "max_fronts";
const METRIC_KEYS: Metric[] = ["orders", "emails", "sms", "ai_tokens", "storage_mb", "webhook_events", "workflow_runs"];

const METRIC_LABEL: Record<Metric, string> = {
  orders: "Ordre",
  emails: "E-poster",
  sms: "SMS",
  ai_tokens: "AI-tokens",
  storage_mb: "Lagring (MB)",
  webhook_events: "Webhook-events",
  workflow_runs: t("plattformFakturering:workflowKjoeringer"),
  api_rate_per_min: "API/min",
  max_fronts: "Maks fronter",
};

interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  monthlyPriceOre: number;
  limits: Record<Metric, number>;
  overageRates: Record<Exclude<Metric, "api_rate_per_min" | "max_fronts">, number>;
  isActive: boolean;
  sortOrder: number;
}

interface FrontOverview {
  frontId: string;
  slug: string;
  name: string;
  isActive: boolean;
  planCode: string;
  planName: string;
  monthlyPriceOre: number;
  rateLimitOverride: number | null;
  effectiveRatePerMin: number;
  nextInvoicePeriod: string;
  currentPeriod: string;
  usage: Record<string, { used: number; quota: number; pct: number }>;
  estimatedOverageOre: number;
  estimatedTotalOre: number;
}

interface OverviewResponse { fronts: FrontOverview[]; period: string }
interface PlansResponse { plans: Plan[] }
interface PlanSnapshot {
  planCode: string;
  planName: string;
  monthlyPriceOre: number;
  limits: Record<Metric, number>;
  overageRates: Record<Exclude<Metric, "api_rate_per_min" | "max_fronts">, number>;
}
interface InvoiceRow {
  id: string;
  frontId: string;
  period: string;
  invoiceNumber: string | null;
  planCode: string;
  baseAmountOre: number;
  overageAmountOre: number;
  totalAmountOre: number;
  status: string;
  pdfUrl: string | null;
  issuedAt: string | null;
  sentAt: string | null;
  sentToEmails: string[] | null;
  planSnapshot: PlanSnapshot | null;
}
interface InvoicesResponse { invoices: InvoiceRow[] }

function fmtNok(ore: number): string {
  return new Intl.NumberFormat("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(ore / 100);
}

function fmtNum(n: number): string {
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(n);
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("nb-NO", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  } catch { return "—"; }
}

function pctTone(pct: number): "ok" | "warn" | "crit" {
  if (pct >= 100) return "crit";
  if (pct >= 80) return "warn";
  return "ok";
}

function DiffArrow({
  from,
  to,
  kind,
  suffix,
  testId,
}: {
  from: number;
  to: number;
  kind: "price" | "quota";
  suffix?: string;
  testId?: string;
}) {
  if (from === to) return null;
  // For kvoter brukes negative tall som «ubegrenset» (∞). Normaliser før
  // sammenligning slik at ∞ alltid er høyere enn alle endelige verdier.
  const norm = (v: number) =>
    kind === "quota" && v < 0 ? Number.POSITIVE_INFINITY : v;
  const nFrom = norm(from);
  const nTo = norm(to);
  if (nFrom === nTo) return null;
  const up = nTo > nFrom;
  // For kvoter: høyere = bedre (grønn), lavere = dårligere (rød).
  // For priser: høyere = dyrere (rød), lavere = billigere (grønn).
  const isPositive = kind === "quota" ? up : !up;
  const color = isPositive ? "text-emerald-400 border-emerald-500/40 bg-emerald-500/10" : "text-rose-400 border-rose-500/40 bg-rose-500/10";
  const arrow = up ? "↑" : "↓";
  const fmtVal = (v: number) => {
    if (kind === "price") return `${fmtNok(v)} kr`;
    if (v < 0) return "∞";
    return `${fmtNum(v)}${suffix ?? ""}`;
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-mono ${color}`}
      title={`Snapshot: ${fmtVal(from)} → Dagens: ${fmtVal(to)}`}
      data-testid={testId}
    >
      <span aria-hidden>{arrow}</span>
      <span>{fmtVal(to)}</span>
    </span>
  );
}

function PctBar({ pct }: { pct: number }) {
  const tone = pctTone(pct);
  const color = tone === "crit" ? "#ef4444" : tone === "warn" ? "#f59e0b" : "#22c55e";
  const w = Math.min(100, Math.max(0, pct));
  return (
    <div className="w-full h-1.5 rounded bg-white/[0.05] overflow-hidden" data-testid={`bar-pct-${pct}`}>
      <div className="h-full" style={{ width: `${w}%`, background: color }} />
    </div>
  );
}

export default function PlattformFakturering() {
  const me = useAdminMe();
  const isSuperAdmin = me.user?.role === "superadmin";
  const queryClient = useQueryClient();

  const plansQuery = useQuery<PlansResponse>({
    queryKey: ["/api/admin/tenant-billing/plans"],
    enabled: !!me.user,
    staleTime: 60_000,
  });
  const overviewQuery = useQuery<OverviewResponse>({
    queryKey: ["/api/admin/tenant-billing/overview"],
    enabled: isSuperAdmin,
    staleTime: 30_000,
  });
  const invoicesQuery = useQuery<InvoicesResponse>({
    queryKey: ["/api/admin/tenant-billing/invoices"],
    enabled: !!me.user,
    staleTime: 30_000,
  });

  const [expandedFrontId, setExpandedFrontId] = useState<string | null>(null);
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);
  const [draftPlanByFront, setDraftPlanByFront] = useState<Record<string, string>>({});
  const [draftRateOverride, setDraftRateOverride] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);

  const subUpdateMutation = useMutation<unknown, Error, { frontId: string; planCode: string; rateLimitOverride: number | null }>({
    mutationFn: async ({ frontId, planCode, rateLimitOverride }) => {
      const res = await fetch(`/api/admin/tenant-billing/fronts/${frontId}/subscription`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planCode, rateLimitOverride }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Lagring feilet");
      return res.json();
    },
    onSuccess: (_d, vars) => {
      setStatusMsg({ tone: "ok", text: `Plan oppdatert for front ${vars.frontId.slice(0, 8)}…` });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/tenant-billing/overview"] });
    },
    onError: (err) => setStatusMsg({ tone: "err", text: String(err.message || err) }),
  });

  const runInvoicesMutation = useMutation<{ ok: boolean; result: { generated: number; skipped: number; failed: number } }, Error, void>({
    mutationFn: async () => {
      const res = await fetch("/api/admin/tenant-billing/run-invoices", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || t("plattformFakturering:kjoeringFeilet"));
      return res.json();
    },
    onSuccess: (data) => {
      setStatusMsg({ tone: "ok", text: t("plattformFakturering:fakturaKjoeringFullfoertDataResult", { dataresultfailed: data.result.failed }) });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/tenant-billing/invoices"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/tenant-billing/overview"] });
    },
    onError: (err) => setStatusMsg({ tone: "err", text: String(err.message || err) }),
  });

  const runQuotaMutation = useMutation<{ ok: boolean; result: { alertsSent: number; alertsSkipped: number; checked: number } }, Error, void>({
    mutationFn: async () => {
      const res = await fetch("/api/admin/tenant-billing/run-quota-check", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Kvote-sjekk feilet");
      return res.json();
    },
    onSuccess: (data) => setStatusMsg({ tone: "ok", text: t("plattformFakturering:kvoteSjekkDataresultalertssentVarslerSendt", { dataresultalertsSent: data.result.alertsSent, dataresultchecked: data.result.checked })}),
    onError: (err) => setStatusMsg({ tone: "err", text: String(err.message || err) }),
  });

  const generateInvoiceMutation = useMutation<{ ok: boolean; result: { generated: number } }, Error, string>({
    mutationFn: async (frontId) => {
      const res = await fetch(`/api/admin/tenant-billing/fronts/${frontId}/generate-invoice`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Generering feilet");
      return res.json();
    },
    onSuccess: (data, frontId) => {
      setStatusMsg({ tone: "ok", text: t("plattformFakturering:fakturaGenerertForFrontFrontidslice08", { frontIdslice08: frontId.slice(0, 8), dataresultgenerated: data.result.generated })});
      queryClient.invalidateQueries({ queryKey: ["/api/admin/tenant-billing/invoices"] });
    },
    onError: (err) => setStatusMsg({ tone: "err", text: String(err.message || err) }),
  });

  const totals = useMemo(() => {
    const fronts = overviewQuery.data?.fronts ?? [];
    const out = { fronts: 0, totalBaseOre: 0, totalOverageOre: 0, totalEstOre: 0, atRisk: 0 };
    for (const f of fronts) {
      out.fronts++;
      out.totalBaseOre += f.monthlyPriceOre;
      out.totalOverageOre += f.estimatedOverageOre;
      out.totalEstOre += f.estimatedTotalOre;
      for (const m of METRIC_KEYS) {
        if (f.usage[m]?.pct >= 80) { out.atRisk++; break; }
      }
    }
    return out;
  }, [overviewQuery.data]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Multi-front", "Plattform-fakturering"]}
      pageTitle="Plattform-fakturering"
      pageSubtitle={t("plattformFakturering:planKatalogRessursforbrukPerFront")}
      nav={matrixcoreNav("plattform-fakturering")}
      accent={accent}
    >
      {!isSuperAdmin && (
        <Card>
          <div className="px-4 py-6 text-center" data-testid="text-billing-no-access">
            <div className="text-[12px] text-zinc-300 font-medium mb-1">Kun for super-admin</div>
            <div className="text-[11px] text-zinc-500">{t("plattformFakturering:duMaaHaSuperAdmin")}</div>
          </div>
        </Card>
      )}

      {isSuperAdmin && (
        <>
          {statusMsg && (
            <div
              className={`mb-3 px-3 py-2 rounded text-[11px] ${
                statusMsg.tone === "ok" ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/30" :
                statusMsg.tone === "warn" ? "bg-amber-500/10 text-amber-200 border border-amber-500/30" :
                "bg-red-500/10 text-red-300 border border-red-500/30"
              }`}
              data-testid="status-billing-msg"
            >
              {statusMsg.text}
            </div>
          )}

          {/* KPIer */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4" data-testid="grid-billing-kpis">
            <KpiCard label="Aktive abonnementer" value={String(totals.fronts)} sub={`Periode ${overviewQuery.data?.period ?? ""}`} accent={accent} />
            <KpiCard label="Plan-grunnpris (måned)" value={`${fmtNok(totals.totalBaseOre)} kr`} sub="Totalt over alle fronter" accent={accent} />
            <KpiCard label="Estimert overstigning" value={`${fmtNok(totals.totalOverageOre)} kr`} sub="Hittil i perioden" accent={accent} />
            <KpiCard label="Fronter med kvote-risiko" value={String(totals.atRisk)} sub={t("plattformFakturering:80PaaMinstNMetric")} accent={accent} />
          </div>

          {/* Handling-knapper */}
          <Card>
            <div className="px-4 py-3 flex flex-wrap items-center gap-3">
              <div className="text-[11px] text-zinc-400 mr-auto">
                <span className="font-mono uppercase tracking-wider text-[10px] text-zinc-500">Driftshandlinger</span>
              </div>
              <button
                type="button"
                onClick={() => runInvoicesMutation.mutate()}
                disabled={runInvoicesMutation.isPending}
                className="px-3 py-1.5 rounded text-[11px] bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 hover:bg-cyan-500/25 disabled:opacity-50"
                data-testid="btn-run-invoices"
              >
                {runInvoicesMutation.isPending ? t("plattformFakturering:kjoerer") : t("plattformFakturering:genererFakturaerForForrigeMaaned")}
              </button>
              <button
                type="button"
                onClick={() => runQuotaMutation.mutate()}
                disabled={runQuotaMutation.isPending}
                className="px-3 py-1.5 rounded text-[11px] bg-amber-500/15 text-amber-200 border border-amber-500/30 hover:bg-amber-500/25 disabled:opacity-50"
                data-testid="btn-run-quota-check"
              >
                {runQuotaMutation.isPending ? t("plattformFakturering:kjoerer") : t("plattformFakturering:kjoerKvoteSjekkNaa")}
              </button>
            </div>
          </Card>

          {/* Plan-katalog */}
          <Card>
            <div className="px-4 pt-4 pb-2">
              <div className="text-[10px] font-mono tracking-[0.2em] text-zinc-500 uppercase">Plan-katalog</div>
              <div className="text-[13px] text-zinc-200 font-medium mt-0.5">Start · Vekst · Skala</div>
            </div>
            {plansQuery.isLoading && (
              <div className="px-4 py-6 text-center text-[11px] text-zinc-500" data-testid="text-plans-loading">Laster planer…</div>
            )}
            {plansQuery.error && (
              <div className="px-4 py-6 text-center text-[11px] text-red-400" data-testid="text-plans-error">
                Kunne ikke hente planer: {String((plansQuery.error as Error).message ?? plansQuery.error)}
              </div>
            )}
            {plansQuery.data?.plans && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 px-4 pb-4">
                {plansQuery.data.plans.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3"
                    data-testid={`card-plan-${p.code}`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <div className="text-[13px] text-zinc-100 font-semibold" data-testid={`text-plan-name-${p.code}`}>{p.name}</div>
                        <div className="text-[10px] font-mono text-zinc-500 uppercase">{p.code}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[14px] text-zinc-100 font-bold" data-testid={`text-plan-price-${p.code}`}>{fmtNok(p.monthlyPriceOre)} kr</div>
                        <div className="text-[10px] text-zinc-500">{t("plattformFakturering:maaned")}</div>
                      </div>
                    </div>
                    {p.description && <p className="text-[11px] text-zinc-400 mb-2">{p.description}</p>}
                    <div className="border-t border-white/[0.05] pt-2 space-y-0.5">
                      {METRIC_KEYS.map((m) => {
                        const limit = p.limits[m] ?? 0;
                        const rate = p.overageRates[m as Exclude<Metric, "api_rate_per_min" | "max_fronts">] ?? 0;
                        return (
                          <div key={m} className="flex items-center justify-between text-[10px]">
                            <span className="text-zinc-500">{METRIC_LABEL[m]}</span>
                            <span className="text-zinc-300 font-mono" data-testid={`text-plan-${p.code}-${m}`}>
                              {limit < 0 ? "∞" : fmtNum(limit)}
                              {rate > 0 && limit >= 0 && (
                                <span className="text-zinc-600 ml-2">+{fmtNok(rate)} kr</span>
                              )}
                            </span>
                          </div>
                        );
                      })}
                      <div className="flex items-center justify-between text-[10px] pt-1.5 mt-1.5 border-t border-white/[0.05]">
                        <span className="text-zinc-500">{METRIC_LABEL.api_rate_per_min}</span>
                        <span className="text-zinc-300 font-mono">{p.limits.api_rate_per_min < 0 ? "∞" : `${p.limits.api_rate_per_min}/min`}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Per-front oversikt */}
          <Card>
            <div className="px-4 pt-4 pb-2 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono tracking-[0.2em] text-zinc-500 uppercase">Fronter — abonnement & forbruk</div>
                <div className="text-[13px] text-zinc-200 font-medium mt-0.5">Periode {overviewQuery.data?.period ?? "—"}</div>
              </div>
              <div className="text-[10px] font-mono text-zinc-500">{overviewQuery.data?.fronts.length ?? 0} fronter</div>
            </div>

            {overviewQuery.isLoading && (
              <div className="px-4 py-6 text-center text-[11px] text-zinc-500" data-testid="text-overview-loading">{t("plattformFakturering:lasterOversikt")}</div>
            )}
            {overviewQuery.error && (
              <div className="px-4 py-6 text-center text-[11px] text-red-400" data-testid="text-overview-error">
                Kunne ikke hente oversikt: {String((overviewQuery.error as Error).message ?? overviewQuery.error)}
              </div>
            )}

            {overviewQuery.data?.fronts.length === 0 && (
              <AdminEmptyState />
            )}

            {(overviewQuery.data?.fronts.length ?? 0) > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead className="border-y border-white/5">
                    <tr className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      <th className="text-left px-4 py-2">Front</th>
                      <th className="text-left px-3 py-2">Plan</th>
                      <th className="text-left px-3 py-2">Rate-limit</th>
                      <th className="text-left px-3 py-2">Forbruk (top)</th>
                      <th className="text-right px-3 py-2">Estimat (md.)</th>
                      <th className="text-right px-3 py-2">Handling</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overviewQuery.data!.fronts.map((f) => {
                      const draftPlan = draftPlanByFront[f.frontId] ?? f.planCode;
                      const draftRate = draftRateOverride[f.frontId] ?? (f.rateLimitOverride != null ? String(f.rateLimitOverride) : "");
                      const dirty = draftPlan !== f.planCode || draftRate !== (f.rateLimitOverride != null ? String(f.rateLimitOverride) : "");
                      const expanded = expandedFrontId === f.frontId;
                      // Topp-3 metrics etter pct
                      const topMetrics = METRIC_KEYS
                        .map((m) => ({ m, ...f.usage[m] }))
                        .filter((u) => u.quota > 0 || u.used > 0)
                        .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))
                        .slice(0, 3);
                      return (
                        <React.Fragment key={f.frontId}>
                        <tr
                          className="border-b border-white/[0.04] hover:bg-white/[0.02] align-top"
                          data-testid={`row-billing-front-${f.slug}`}
                        >
                          <td className="px-4 py-3">
                            <div className="text-zinc-100 font-medium" data-testid={`text-front-name-${f.slug}`}>{f.name}</div>
                            <div className="text-[10px] font-mono text-zinc-500">{f.slug}</div>
                          </td>
                          <td className="px-3 py-3">
                            <select
                              value={draftPlan}
                              onChange={(e) => setDraftPlanByFront((prev) => ({ ...prev, [f.frontId]: e.target.value }))}
                              className="bg-zinc-900 border border-white/10 rounded px-2 py-1 text-[11px] text-zinc-100"
                              data-testid={`select-plan-${f.slug}`}
                            >
                              {(plansQuery.data?.plans ?? []).map((p) => (
                                <option key={p.code} value={p.code}>{p.name}</option>
                              ))}
                            </select>
                            <div className="text-[10px] text-zinc-500 mt-1">Faktureres fra {f.nextInvoicePeriod}</div>
                          </td>
                          <td className="px-3 py-3">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={draftRate}
                              placeholder={`${f.effectiveRatePerMin}/min`}
                              onChange={(e) => setDraftRateOverride((prev) => ({ ...prev, [f.frontId]: e.target.value.replace(/\D/g, "") }))}
                              className="bg-zinc-900 border border-white/10 rounded px-2 py-1 text-[11px] text-zinc-100 w-20"
                              data-testid={`input-ratelimit-${f.slug}`}
                            />
                            <div className="text-[10px] text-zinc-500 mt-1">/min · tomt = plan-default</div>
                          </td>
                          <td className="px-3 py-3 min-w-[180px]">
                            {topMetrics.length === 0 && <div className="text-zinc-600 text-[10px]">Ingen forbruk</div>}
                            {topMetrics.map((u) => (
                              <div key={u.m} className="mb-1.5" data-testid={`usage-${f.slug}-${u.m}`}>
                                <div className="flex items-center justify-between text-[10px] text-zinc-400">
                                  <span>{METRIC_LABEL[u.m as Metric]}</span>
                                  <span className="font-mono">
                                    {fmtNum(u.used)} / {u.quota < 0 ? "∞" : fmtNum(u.quota)}
                                    {u.quota > 0 && <span className="text-zinc-600 ml-1.5">({u.pct}%)</span>}
                                  </span>
                                </div>
                                {u.quota > 0 && <PctBar pct={u.pct} />}
                              </div>
                            ))}
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            <div className="text-zinc-100 font-mono" data-testid={`text-est-total-${f.slug}`}>{fmtNok(f.estimatedTotalOre)} kr</div>
                            <div className="text-[10px] text-zinc-500 font-mono">
                              {fmtNok(f.monthlyPriceOre)} + {fmtNok(f.estimatedOverageOre)}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap space-y-1">
                            <button
                              type="button"
                              onClick={() => setExpandedFrontId((cur) => cur === f.frontId ? null : f.frontId)}
                              className={`px-2 py-1 rounded text-[10px] border ${
                                expanded
                                  ? "bg-cyan-500/25 text-cyan-100 border-cyan-500/50"
                                  : "bg-white/[0.03] text-zinc-300 border-white/10 hover:bg-white/[0.06]"
                              }`}
                              data-testid={`btn-toggle-trend-${f.slug}`}
                              aria-expanded={expanded}
                            >
                              {expanded ? "Skjul trend" : "Trend (12 md)"}
                            </button>
                            <button
                              type="button"
                              onClick={() => subUpdateMutation.mutate({
                                frontId: f.frontId,
                                planCode: draftPlan,
                                rateLimitOverride: draftRate.trim() === "" ? null : Number(draftRate),
                              })}
                              disabled={!dirty || subUpdateMutation.isPending}
                              className="ml-1 px-2 py-1 rounded text-[10px] bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 hover:bg-cyan-500/25 disabled:opacity-40"
                              data-testid={`btn-save-sub-${f.slug}`}
                            >
                              {t("plattformFakturering:lagre")}
                            </button>
                            <button
                              type="button"
                              onClick={() => generateInvoiceMutation.mutate(f.frontId)}
                              disabled={generateInvoiceMutation.isPending}
                              className="ml-1 px-2 py-1 rounded text-[10px] bg-zinc-700 text-zinc-200 hover:bg-zinc-600 disabled:opacity-40"
                              data-testid={`btn-gen-invoice-${f.slug}`}
                            >
                              {t("plattformFakturering:genererNaa")}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr
                            className="border-b border-white/[0.04] bg-black/20"
                            data-testid={`row-trend-${f.slug}`}
                          >
                            <td colSpan={6} className="px-4 py-4">
                              <FrontUsageHistoryChart
                                frontId={f.frontId}
                                frontName={f.name}
                                variant="dark"
                              />
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Faktura-historikk */}
          <Card>
            <div className="px-4 pt-4 pb-2 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono tracking-[0.2em] text-zinc-500 uppercase">{t("plattformFakturering:plattformFakturaer")}</div>
                <div className="text-[13px] text-zinc-200 font-medium mt-0.5">Siste {invoicesQuery.data?.invoices.length ?? 0} fakturaer</div>
              </div>
            </div>

            {invoicesQuery.isLoading && (
              <div className="px-4 py-6 text-center text-[11px] text-zinc-500" data-testid="text-invoices-loading">{t("plattformFakturering:lasterFakturaer")}</div>
            )}
            {invoicesQuery.error && (
              <div className="px-4 py-6 text-center text-[11px] text-red-400" data-testid="text-invoices-error">
                Kunne ikke hente fakturaer: {String((invoicesQuery.error as Error).message ?? invoicesQuery.error)}
              </div>
            )}
            {invoicesQuery.data?.invoices.length === 0 && (
              <AdminEmptyState />
            )}
            {(invoicesQuery.data?.invoices.length ?? 0) > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead className="border-y border-white/5">
                    <tr className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      <th className="text-left px-4 py-2">Nummer</th>
                      <th className="text-left px-3 py-2">Periode</th>
                      <th className="text-left px-3 py-2">Front</th>
                      <th className="text-left px-3 py-2">Plan</th>
                      <th className="text-right px-3 py-2">{t("plattformFakturering:beloep")}</th>
                      <th className="text-left px-3 py-2">Status</th>
                      <th className="text-left px-3 py-2">Sendt</th>
                      <th className="text-right px-3 py-2">Detaljer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoicesQuery.data!.invoices.map((inv) => {
                      const front = overviewQuery.data?.fronts.find((f) => f.frontId === inv.frontId);
                      const snap = inv.planSnapshot;
                      const expanded = expandedInvoiceId === inv.id;
                      const currentPlan = snap
                        ? (plansQuery.data?.plans ?? []).find((p) => p.code === snap.planCode)
                        : undefined;
                      const planMissing = !!snap && !currentPlan;
                      return (
                        <React.Fragment key={inv.id}>
                        <tr className="border-b border-white/[0.04] hover:bg-white/[0.02]" data-testid={`row-invoice-${inv.id}`}>
                          <td className="px-4 py-2 font-mono text-zinc-200" data-testid={`text-invoice-number-${inv.id}`}>{inv.invoiceNumber ?? "—"}</td>
                          <td className="px-3 py-2 text-zinc-300">{inv.period}</td>
                          <td className="px-3 py-2 text-zinc-300">{front?.name ?? inv.frontId.slice(0, 8)}</td>
                          <td className="px-3 py-2">
                            <div className="text-zinc-200" data-testid={`text-invoice-plan-name-${inv.id}`}>
                              {snap?.planName ?? "—"}
                            </div>
                            <div className="text-[10px] text-zinc-500 uppercase font-mono" data-testid={`text-invoice-plan-code-${inv.id}`}>
                              {inv.planCode}
                              {!snap && (
                                <span
                                  className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30 normal-case tracking-normal"
                                  data-testid={`badge-no-snapshot-${inv.id}`}
                                >
                                  snapshot mangler
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-zinc-100" data-testid={`text-invoice-total-${inv.id}`}>{fmtNok(inv.totalAmountOre)} kr</td>
                          <td className="px-3 py-2">
                            <StatusPill tone={inv.status === "paid" ? "ok" : inv.status === "issued" ? "info" : inv.status === "overdue" ? "warn" : "info"}>
                              {inv.status}
                            </StatusPill>
                          </td>
                          <td className="px-3 py-2 text-zinc-500">{fmtDate(inv.sentAt)}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setExpandedInvoiceId((cur) => cur === inv.id ? null : inv.id)}
                              className={`px-2 py-1 rounded text-[10px] border ${
                                expanded
                                  ? "bg-cyan-500/25 text-cyan-100 border-cyan-500/50"
                                  : "bg-white/[0.03] text-zinc-300 border-white/10 hover:bg-white/[0.06]"
                              }`}
                              data-testid={`btn-toggle-invoice-detail-${inv.id}`}
                              aria-expanded={expanded}
                            >
                              {expanded ? "Skjul" : "Vis plan"}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="border-b border-white/[0.04] bg-black/20" data-testid={`row-invoice-detail-${inv.id}`}>
                            <td colSpan={8} className="px-4 py-4">
                              <div className="text-[10px] font-mono tracking-[0.2em] text-zinc-500 uppercase mb-2">
                                {t("plattformFakturering:planPaaUtstedingstidspunktet")}
                              </div>
                              {!snap && (
                                <div
                                  className="px-3 py-2 rounded bg-amber-500/10 text-amber-200 border border-amber-500/30 text-[11px]"
                                  data-testid={`text-no-snapshot-${inv.id}`}
                                >
                                  {t("plattformFakturering:planSnapshotIkkeTilgjengeligFor")}
                                  Viser kun gjeldende plan-kode: <span className="font-mono">{inv.planCode}</span>.
                                </div>
                              )}
                              {snap && (
                                <>
                                  {planMissing && (
                                    <div
                                      className="mb-3 px-3 py-2 rounded bg-zinc-500/10 text-zinc-300 border border-zinc-500/30 text-[11px]"
                                      data-testid={`text-current-plan-missing-${inv.id}`}
                                    >
                                      Dagens plan med kode <span className="font-mono">{snap.planCode}</span> finnes ikke lenger — kan ikke vise differanse mot gjeldende plan.
                                    </div>
                                  )}
                                  {currentPlan && (
                                    <div className="mb-3 text-[10px] text-zinc-500" data-testid={`text-diff-legend-${inv.id}`}>
                                      Sammenligning mot dagens plan «{currentPlan.name}». Endringer er markert med pil og farge.
                                    </div>
                                  )}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                  <div>
                                    <div className="flex items-baseline justify-between mb-2">
                                      <div>
                                        <div className="text-[12px] text-zinc-100 font-semibold" data-testid={`text-snapshot-plan-name-${inv.id}`}>
                                          {snap.planName}
                                        </div>
                                        <div className="text-[10px] font-mono text-zinc-500 uppercase">{snap.planCode}</div>
                                      </div>
                                      <div className="text-right">
                                        <div className="text-[12px] text-zinc-100 font-mono" data-testid={`text-snapshot-monthly-${inv.id}`}>
                                          {fmtNok(snap.monthlyPriceOre)} kr
                                        </div>
                                        <div className="text-[10px] text-zinc-500">{t("plattformFakturering:maanedGrunnpris")}</div>
                                        {currentPlan && currentPlan.monthlyPriceOre !== snap.monthlyPriceOre && (
                                          <DiffArrow
                                            from={snap.monthlyPriceOre}
                                            to={currentPlan.monthlyPriceOre}
                                            kind="price"
                                            testId={`diff-monthly-${inv.id}`}
                                          />
                                        )}
                                      </div>
                                    </div>
                                    <div className="border-t border-white/[0.05] pt-2 space-y-0.5">
                                      <div className="text-[10px] font-mono tracking-[0.15em] text-zinc-500 uppercase mb-1">Kvoter</div>
                                      {METRIC_KEYS.map((m) => {
                                        const limit = snap.limits[m] ?? 0;
                                        const curLimit = currentPlan?.limits[m];
                                        const changed = currentPlan != null && curLimit !== undefined && curLimit !== limit;
                                        return (
                                          <div key={m} className="flex items-center justify-between text-[10px]">
                                            <span className="text-zinc-500">{METRIC_LABEL[m]}</span>
                                            <span className="text-zinc-300 font-mono flex items-center gap-2" data-testid={`text-snapshot-limit-${inv.id}-${m}`}>
                                              <span>{limit < 0 ? "∞" : fmtNum(limit)}</span>
                                              {changed && (
                                                <DiffArrow
                                                  from={limit}
                                                  to={curLimit!}
                                                  kind="quota"
                                                  testId={`diff-limit-${inv.id}-${m}`}
                                                />
                                              )}
                                            </span>
                                          </div>
                                        );
                                      })}
                                      <div className="flex items-center justify-between text-[10px] pt-1.5 mt-1.5 border-t border-white/[0.05]">
                                        <span className="text-zinc-500">{METRIC_LABEL.api_rate_per_min}</span>
                                        <span className="text-zinc-300 font-mono flex items-center gap-2" data-testid={`text-snapshot-limit-${inv.id}-api_rate_per_min`}>
                                          <span>{snap.limits.api_rate_per_min < 0 ? "∞" : `${snap.limits.api_rate_per_min}/min`}</span>
                                          {currentPlan && currentPlan.limits.api_rate_per_min !== snap.limits.api_rate_per_min && (
                                            <DiffArrow
                                              from={snap.limits.api_rate_per_min}
                                              to={currentPlan.limits.api_rate_per_min}
                                              kind="quota"
                                              suffix="/min"
                                              testId={`diff-limit-${inv.id}-api_rate_per_min`}
                                            />
                                          )}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[10px] font-mono tracking-[0.15em] text-zinc-500 uppercase mb-1">Overstigningspriser</div>
                                    <div className="space-y-0.5">
                                      {METRIC_KEYS.map((m) => {
                                        const key = m as Exclude<Metric, "api_rate_per_min" | "max_fronts">;
                                        const rate = snap.overageRates[key] ?? 0;
                                        const curRate = currentPlan?.overageRates[key];
                                        const changed = currentPlan != null && curRate !== undefined && curRate !== rate;
                                        return (
                                          <div key={m} className="flex items-center justify-between text-[10px]">
                                            <span className="text-zinc-500">
                                              {METRIC_LABEL[m]}
                                              {m === "ai_tokens" && <span className="text-zinc-600"> (per 1000)</span>}
                                            </span>
                                            <span className="text-zinc-300 font-mono flex items-center gap-2" data-testid={`text-snapshot-overage-${inv.id}-${m}`}>
                                              <span>{rate > 0 ? `${fmtNok(rate)} kr` : "—"}</span>
                                              {changed && (
                                                <DiffArrow
                                                  from={rate}
                                                  to={curRate!}
                                                  kind="price"
                                                  testId={`diff-overage-${inv.id}-${m}`}
                                                />
                                              )}
                                            </span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                                </>
                              )}
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </NerveShell>
  );
}
