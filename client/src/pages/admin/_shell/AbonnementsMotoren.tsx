import { useCallback, useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { ChurnRisikoDetaljDrawerOverlay, ChurnRisikoRecord } from "./ChurnRisikoDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import {
  useCustomerStats,
  useMonthlyRevenue,
  useSubscriptionStats,
  useAtRiskSubscriptions,
  useInternalSubscriptions,
  useSubscriptionPlansLite,
  usePauseSubscription,
  useResumeSubscription,
  useSkipNextSubscription,
  useCancelSubscription,
  formatNok,
  type AtRiskSubscriptionRow,
  type InternalSubscriptionNextWindow,
  type InternalSubscriptionRow,
  type SubscriptionPlanLite,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("abo");

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return (
    <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>
  );
}

function subName(s: AtRiskSubscriptionRow): string {
  const fn = (s.firstName || "").trim();
  const ln = (s.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  if (full) return full;
  if (s.email) return s.email;
  if (s.phone) return s.phone;
  return "Ukjent kunde";
}

function subInitials(s: AtRiskSubscriptionRow): string {
  const fn = (s.firstName || "").trim();
  const ln = (s.lastName || "").trim();
  const a = fn.charAt(0).toUpperCase();
  const b = ln.charAt(0).toUpperCase();
  if (a || b) return `${a}${b}`;
  if (s.email) return s.email.charAt(0).toUpperCase();
  if (s.phone) return s.phone.slice(-2);
  return "??";
}

function subToChurn(s: AtRiskSubscriptionRow): ChurnRisikoRecord {
  const daysSinceCancel = s.cancelledDate ? Math.floor((Date.now() - new Date(s.cancelledDate).getTime()) / 86400000) : null;
  const score = s.status === "on-hold" ? 90
    : s.cancelAtPeriodEnd ? 75
    : s.status === "paused" ? 55
    : s.status === "pending-cancel" ? 80
    : daysSinceCancel != null && daysSinceCancel <= 7 ? 70
    : 45;
  const tone: ChurnRisikoRecord["tone"] = score >= 75 ? "crit" : score >= 55 ? "warn" : "info";
  const arsak = s.status === "on-hold" ? "Mislykket fornying — fakturahold"
    : s.cancelAtPeriodEnd ? "Sagt opp — løper ut etter neste periode"
    : s.status === "paused" ? "Pauset av kunden"
    : s.status === "pending-cancel" ? "Avventer kansellering"
    : daysSinceCancel != null ? `Kansellert for ${daysSinceCancel} dager siden`
    : "Avvik i abonnement";
  const periode = s.billingPeriod === "month" ? "Mnd" : s.billingPeriod === "year" ? "År" : s.billingPeriod === "week" ? "Uke" : "—";
  const nokVal = s.recurringAmount != null ? Math.round(s.recurringAmount / 100) : 0;
  const grep = s.status === "on-hold" ? "Manuell betalingsforsøk"
    : s.cancelAtPeriodEnd ? "Win-back: 15 % rabatt"
    : s.status === "paused" ? "Fornyings-påminnelse"
    : "Personlig oppfølging";
  return {
    id: s.id,
    navn: subName(s),
    initialer: subInitials(s),
    plan: s.planId ? `Plan ${s.planId.slice(0, 6)}` : `${periode} · ${formatNok(nokVal)} kr`,
    siden: s.cancelledDate
      ? new Date(s.cancelledDate).toLocaleDateString("nb-NO")
      : s.nextBillingAt
        ? `Neste: ${new Date(s.nextBillingAt).toLocaleDateString("nb-NO")}`
        : s.startDate
          ? `Start: ${new Date(s.startDate).toLocaleDateString("nb-NO")}`
          : "—",
    risiko: score,
    tone,
    arsak,
    trend: [10, 8, 6, 4, 4, 3, 2],
    grep,
  };
}

function statusLabel(s: string): string {
  switch (s) {
    case "active": return "Aktiv";
    case "on-hold": return "Fakturahold";
    case "paused": return "Pauset";
    case "pending-cancel": return "Avventer oppsigelse";
    case "cancelled": return "Kansellert";
    case "expired": return "Utløpt";
    default: return s;
  }
}

function oreToK(ore: number): number {
  return Math.round(ore / 100 / 1000);
}

// =====================================================================
// Task #384 — Alle abonnementer: paginert liste med søk + filter +
// hurtighandlinger.
// =====================================================================

const STATUS_FILTERS: { id: string; label: string }[] = [
  { id: "active", label: "Aktiv" },
  { id: "paused", label: "Pauset" },
  { id: "on-hold", label: "Fakturahold" },
  { id: "cancelled", label: "Kansellert" },
  { id: "expired", label: "Utløpt" },
];

const WINDOW_FILTERS: { id: InternalSubscriptionNextWindow; label: string }[] = [
  { id: "today", label: "I dag" },
  { id: "next7", label: "Neste 7 d" },
  { id: "next30", label: "Neste 30 d" },
  { id: "overdue", label: "Forsinket" },
];

const PAGE_SIZE = 25;

function statusBadgeClass(status: string): string {
  switch (status) {
    case "active": return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "paused": return "bg-amber-50 text-amber-700 border-amber-200";
    case "on-hold": return "bg-rose-50 text-rose-700 border-rose-200";
    case "pending-cancel": return "bg-orange-50 text-orange-700 border-orange-200";
    case "cancelled": return "bg-slate-100 text-slate-600 border-slate-200";
    case "expired": return "bg-stone-100 text-stone-600 border-stone-200";
    default: return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

function rowName(s: InternalSubscriptionRow): string {
  const fn = (s.firstName || "").trim();
  const ln = (s.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  if (full) return full;
  if (s.email) return s.email;
  if (s.phone) return s.phone;
  return "Ukjent kunde";
}

function periodLabel(unit: string | null): string {
  if (!unit) return "—";
  switch (unit) {
    case "day": return "dag";
    case "week": return "uke";
    case "month": return "mnd";
    case "year": return "år";
    default: return unit;
  }
}

function planLabel(planId: string | null, plans: SubscriptionPlanLite[] | undefined): string {
  if (!planId) return "—";
  const found = plans?.find((p) => p.id === planId);
  if (found) return found.name;
  return `Plan ${planId.slice(0, 6)}`;
}

function formatDateNo(date: string | null): string {
  if (!date) return "—";
  try {
    return new Date(date).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "—";
  }
}

function formatMrr(s: InternalSubscriptionRow): string {
  if (s.recurringAmount == null) return "—";
  const kr = Math.round(s.recurringAmount / 100);
  return `${formatNok(kr)} kr / ${periodLabel(s.billingPeriod)}`;
}

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function FilterChip({ active, onClick, children, testId }: { active: boolean; onClick: () => void; children: React.ReactNode; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={`text-[11px] px-2.5 py-1 rounded-full border transition ${
        active
          ? `${accent.bg} text-white border-transparent`
          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
      }`}
    >
      {children}
    </button>
  );
}

function StateRow({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <tr><td colSpan={7} className="py-6 text-center text-[12px] text-slate-500" data-testid={testId}>{children}</td></tr>
  );
}

function AlleAbonnementerSeksjon() {
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [planFilter, setPlanFilter] = useState<string[]>([]);
  const [windowFilter, setWindowFilter] = useState<InternalSubscriptionNextWindow | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [offset, setOffset] = useState(0);
  const debouncedSearch = useDebounce(searchInput.trim(), 300);

  // Når filtere endres må vi tilbakestille pagineringen.
  useEffect(() => { setOffset(0); }, [statusFilter, planFilter.join(","), windowFilter, debouncedSearch]);

  const planFilterId = planFilter.length === 1 ? planFilter[0] : undefined;
  const listQ = useInternalSubscriptions({
    status: statusFilter ?? undefined,
    planId: planFilterId,
    nextWindow: windowFilter ?? undefined,
    search: debouncedSearch || undefined,
    limit: PAGE_SIZE,
    offset,
  });
  const plansQ = useSubscriptionPlansLite();

  // Klient-side filtrering for multi-plan (backend støtter bare én planId).
  const filteredRows = useMemo(() => {
    const rows = listQ.data?.rows ?? [];
    if (planFilter.length <= 1) return rows;
    const set = new Set(planFilter);
    return rows.filter((r) => r.planId && set.has(r.planId));
  }, [listQ.data, planFilter]);

  const totalRaw = listQ.data?.total ?? 0;
  // Når vi multi-filtrerer på plan klientsiden er totalen vanskelig å regne
  // ut eksakt — vis "≥ N" så brukeren ikke blir lurt.
  const totalIsApprox = planFilter.length > 1;
  const totalLabel = totalIsApprox ? `≥ ${filteredRows.length}` : String(totalRaw);

  const pauseM = usePauseSubscription();
  const resumeM = useResumeSubscription();
  const skipM = useSkipNextSubscription();
  const cancelM = useCancelSubscription();

  const togglePlan = (id: string) => {
    setPlanFilter((prev) => prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]);
  };

  const runAction = useCallback(async (
    action: "pause" | "resume" | "skip" | "cancel",
    row: InternalSubscriptionRow,
  ) => {
    try {
      const name = rowName(row);
      if (action === "pause") {
        await pauseM.mutateAsync({ id: row.id });
        toast({ title: "Abonnement pauset", description: `${name} er satt på pause.` });
      } else if (action === "resume") {
        await resumeM.mutateAsync({ id: row.id });
        toast({ title: "Abonnement gjenopptatt", description: `${name} løper igjen.` });
      } else if (action === "skip") {
        await skipM.mutateAsync({ id: row.id });
        toast({ title: "Hoppet over neste fornying", description: `Neste runde for ${name} er hoppet over.` });
      } else if (action === "cancel") {
        await cancelM.mutateAsync({ id: row.id, atPeriodEnd: true });
        toast({ title: "Sagt opp ved periodeslutt", description: `${name} avsluttes når inneværende periode er ute.` });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Ukjent feil";
      toast({ title: "Handlingen feilet", description: message, variant: "destructive" });
    }
  }, [pauseM, resumeM, skipM, cancelM, toast]);

  const pageStart = totalRaw === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + PAGE_SIZE, totalRaw);
  const canPrev = offset > 0;
  const canNext = !totalIsApprox && offset + PAGE_SIZE < totalRaw;

  return (
    <Card
      title="Alle abonnementer"
      subtitle={listQ.isSuccess ? `${totalLabel} treff · viser ${pageStart}–${pageEnd}` : "Henter abonnementer…"}
      action={
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Søk navn, e-post eller telefon"
            className="text-[12px] px-3 py-1.5 border border-slate-200 rounded-md w-64 focus:outline-none focus:ring-1 focus:ring-blue-500"
            data-testid="input-subscription-search"
          />
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-slate-400 mr-1">Status</span>
          <FilterChip active={statusFilter === null} onClick={() => setStatusFilter(null)} testId="chip-status-all">Alle</FilterChip>
          {STATUS_FILTERS.map((f) => (
            <FilterChip
              key={f.id}
              active={statusFilter === f.id}
              onClick={() => setStatusFilter(statusFilter === f.id ? null : f.id)}
              testId={`chip-status-${f.id}`}
            >
              {f.label}
            </FilterChip>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-slate-400 mr-1">Fornying</span>
          <FilterChip active={windowFilter === null} onClick={() => setWindowFilter(null)} testId="chip-window-any">Når som helst</FilterChip>
          {WINDOW_FILTERS.map((f) => (
            <FilterChip
              key={f.id}
              active={windowFilter === f.id}
              onClick={() => setWindowFilter(windowFilter === f.id ? null : f.id)}
              testId={`chip-window-${f.id}`}
            >
              {f.label}
            </FilterChip>
          ))}
        </div>

        {(plansQ.data?.length ?? 0) > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 mr-1">Plan</span>
            {plansQ.data!.map((p) => (
              <FilterChip
                key={p.id}
                active={planFilter.includes(p.id)}
                onClick={() => togglePlan(p.id)}
                testId={`chip-plan-${p.id}`}
              >
                {p.name}
              </FilterChip>
            ))}
            {planFilter.length > 0 && (
              <button
                type="button"
                onClick={() => setPlanFilter([])}
                className="text-[11px] text-slate-500 underline hover:text-slate-700"
                data-testid="link-plan-clear"
              >
                Nullstill
              </button>
            )}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="table-internal-subscriptions">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Kunde</th>
              <th className="text-left">Plan</th>
              <th className="text-left">Status</th>
              <th className="text-left">Neste fornying</th>
              <th className="text-right">MRR</th>
              <th className="text-right">Sist endret</th>
              <th className="text-right pr-1">Handling</th>
            </tr>
          </thead>
          <tbody>
            {listQ.isLoading && <StateRow testId="state-list-loading">Henter abonnementer…</StateRow>}
            {listQ.isError && <StateRow testId="state-list-error">Feil: {(listQ.error as Error).message}</StateRow>}
            {listQ.isSuccess && filteredRows.length === 0 && (
              <StateRow testId="state-list-empty">Ingen abonnementer matcher filteret.</StateRow>
            )}
            {filteredRows.map((s) => {
              const isCancelled = s.status === "cancelled" || s.status === "expired";
              const isPaused = s.status === "paused";
              return (
                <tr key={s.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50" data-testid={`row-subscription-${s.id}`}>
                  <td className="py-2.5">
                    <div className="font-medium text-slate-800" data-testid={`text-name-${s.id}`}>{rowName(s)}</div>
                    <div className="text-[11px] text-slate-500">{s.email || s.phone || "—"}</div>
                  </td>
                  <td className="text-[12px] text-slate-600" data-testid={`text-plan-${s.id}`}>{planLabel(s.planId, plansQ.data)}</td>
                  <td>
                    <span className={`inline-flex items-center text-[10px] px-2 py-0.5 border rounded-full ${statusBadgeClass(s.status)}`} data-testid={`badge-status-${s.id}`}>
                      {statusLabel(s.status)}
                      {s.cancelAtPeriodEnd ? <span className="ml-1 text-[9px] opacity-70">· slutt v/period</span> : null}
                    </span>
                  </td>
                  <td className="text-[12px] text-slate-600" data-testid={`text-next-${s.id}`}>{formatDateNo(s.nextBillingAt)}</td>
                  <td className="text-right text-[12px] text-slate-700 tabular-nums" data-testid={`text-mrr-${s.id}`}>{formatMrr(s)}</td>
                  <td className="text-right text-[11px] text-slate-500" data-testid={`text-updated-${s.id}`}>{formatDateNo(s.updatedAt)}</td>
                  <td className="text-right pr-1">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="text-[11px] px-2 py-1 border border-slate-200 rounded-md hover:bg-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                          data-testid={`button-actions-${s.id}`}
                          aria-label={`Åpne handlinger for ${rowName(s)}`}
                        >
                          ⋯
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-slate-400">Hurtighandlinger</DropdownMenuLabel>
                        {isPaused ? (
                          <DropdownMenuItem
                            onSelect={() => runAction("resume", s)}
                            data-testid={`action-resume-${s.id}`}
                          >
                            Gjenoppta abonnement
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            onSelect={() => runAction("pause", s)}
                            disabled={isCancelled}
                            data-testid={`action-pause-${s.id}`}
                          >
                            Pause abonnement
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onSelect={() => runAction("skip", s)}
                          disabled={isCancelled || isPaused}
                          data-testid={`action-skip-${s.id}`}
                        >
                          Hopp over neste fornying
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => runAction("cancel", s)}
                          disabled={isCancelled || (s.cancelAtPeriodEnd ?? false)}
                          className="text-rose-600 focus:text-rose-700"
                          data-testid={`action-cancel-${s.id}`}
                        >
                          Si opp ved periodeslutt
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100 text-[12px] text-slate-500">
        <div data-testid="text-pagination-info">
          {totalRaw === 0 ? "Ingen treff" : `Viser ${pageStart}–${pageEnd} av ${totalLabel}`}
          {totalIsApprox && <span className="ml-2 text-[10px] uppercase tracking-wider text-amber-600">multi-plan filter aktivt</span>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            disabled={!canPrev}
            className="px-3 py-1 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="button-page-prev"
          >
            ← Forrige
          </button>
          <button
            type="button"
            onClick={() => setOffset(offset + PAGE_SIZE)}
            disabled={!canNext}
            className="px-3 py-1 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="button-page-next"
          >
            Neste →
          </button>
        </div>
      </div>
    </Card>
  );
}

export default function AbonnementsMotoren() {
  const subStatsQ = useSubscriptionStats();
  const customerStatsQ = useCustomerStats();
  const revenueQ = useMonthlyRevenue(12);
  const atRiskQ = useAtRiskSubscriptions(10);

  const churnRows = useMemo(() => (atRiskQ.data || []).map((s) => subToChurn(s)), [atRiskQ.data]);

  const resolveChurn = useCallback((id: string): ChurnRisikoRecord | null => {
    return churnRows.find((r) => r.id === id) ?? null;
  }, [churnRows]);
  const [valgtChurn, setValgtChurn] = useOverlayParam<ChurnRisikoRecord>("churn", resolveChurn);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const subs = subStatsQ.data;
  const customerStats = customerStatsQ.data;
  const revenue = revenueQ.data;

  const mrrK = subs ? oreToK(subs.mrrOre) : 0;
  const arrK = subs ? oreToK(subs.arrOre) : 0;
  const expectedK = subs ? oreToK(subs.expectedNext30DaysOre) : 0;
  const champions = customerStats?.champions ?? 0;
  const loyal = customerStats?.loyal ?? 0;

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Abo-motor", "Hovedoversikt"]}
      pageTitle="Abonnements-motoren"
      pageSubtitle="MRR, fornying og at-risk — sanntid fra abonnement-tabellen"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">↧ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-plan">+ Ny abo-plan</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Abonnement-status</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-page-subtitle">
          {subs
            ? `${subs.active} aktive · ${subs.paused} pauset · ${subs.onHold} fakturahold · ${subs.churned30d} churn (30 d)`
            : "Henter abonnement-statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="MRR"
          value={subs ? `${formatNok(mrrK)}k` : "—"}
          sub="NOK månedlig (aktive)"
          delta={subs ? `${subs.active} abo` : "henter…"}
          deltaTone={subs && subs.mrrOre > 0 ? "up" : "flat"}
          icon="$"
          onClick={goto("rapport")}
          testId="kpi-mrr"
        />
        <KpiCard
          accent={accent}
          label="ARR"
          value={subs ? `${formatNok(arrK)}k` : "—"}
          sub="NOK årlig (MRR × 12)"
          delta={subs && subs.expectedNext30DaysOre > 0 ? `${formatNok(expectedK)}k neste 30 d` : "ingen forventede"}
          deltaTone="up"
          icon="∑"
          onClick={goto("rapport")}
          testId="kpi-arr"
        />
        <KpiCard
          accent={accent}
          label="AKTIVE ABO"
          value={subs ? String(subs.active) : "—"}
          sub={subs ? `${subs.cancelAtPeriodEnd} oppsagt v/period-slutt` : "—"}
          delta={subs && subs.avgRecurringAmount > 0 ? `Snitt ${formatNok(Math.round(subs.avgRecurringAmount / 100))} kr` : "henter…"}
          deltaTone="up"
          icon="◉"
          onClick={goto("kunder")}
          testId="kpi-aktive-abo"
        />
        <KpiCard
          accent={accent}
          label="CHURN 30 D"
          value={subs ? String(subs.churned30d) : "—"}
          sub={subs ? `${subs.churnRate30d}% rate` : "—"}
          delta={subs ? `${subs.onHold} fakturahold` : "henter…"}
          deltaTone={subs && subs.churned30d > 0 ? "down" : "flat"}
          icon="↘"
          onClick={goto("kunder")}
          testId="kpi-churn"
        />
      </div>

      <AiInsightRow
        items={[
          { tone: subs && subs.mrrOre > 0 ? "mulighet" : "advarsel", label: "MRR",
            text: subs ? `${formatNok(Math.round(subs.mrrOre / 100))} kr aktiv MRR` : "Henter MRR…",
            sub: !subs
              ? "Henter abonnement-statistikk…"
              : subs.mrrOre === 0
                ? "Ingen aktive abonnementer. Lansér første abo-plan for å starte gjenkjøp."
                : `Forventet ${formatNok(Math.round(subs.expectedNext30DaysOre / 100))} kr i fornying neste 30 dager.`,
            onClick: goto("rapport"), testId: "ai-insight-mrr" },
          { tone: subs && subs.renewalsLast30Days > 0 ? "mulighet" : "advarsel", label: "FORNYING",
            text: subs ? `${subs.renewalsLast30Days} fornyings-ordre siste 30 d` : "Henter…",
            sub: subs && subs.renewalsLast30Days > 0
              ? `${subs.renewalSuccessRate}% suksess-rate på fornyings-betalinger.`
              : "Ingen fornyings-ordre ennå. Følg opp første abo-syklus.",
            onClick: goto("rapport"), testId: "ai-insight-fornying" },
          { tone: subs && subs.onHold > 0 ? "advarsel" : (subs && subs.cancelAtPeriodEnd > 0 ? "advarsel" : "mulighet"), label: "RISIKO",
            text: subs ? `${subs.onHold + subs.cancelAtPeriodEnd + subs.paused} risiko-abo` : "Henter…",
            sub: subs && subs.onHold > 0
              ? `${subs.onHold} kunder har mislykket betaling — krever manuell oppfølging.`
              : "Hold øye med fakturahold og oppsigelser.",
            onClick: goto("kunder"), testId: "ai-insight-risiko" },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title="Omsetning siste 12 mnd" subtitle="kNOK · alle ordre (inkl. abo-fornying)" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Inneværende</span><span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-300 rounded-full" />Forrige</span></div>}
        >
          {revenueQ.isLoading && <StateNote testId="state-rev-loading">Henter omsetning…</StateNote>}
          {revenueQ.isError && <StateNote testId="state-rev-error" tone="warn">Feil: {(revenueQ.error as Error).message}</StateNote>}
          {revenue && (
            <LineChart series={revenue.current.map((v) => Math.round(v / 1000))} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 3))} />
          )}
        </Card>
        <Card title="Status-fordeling" subtitle={subs ? `${subs.total} abonnementer totalt` : "—"}>
          {subStatsQ.isLoading && <StateNote testId="state-substats-loading">Henter…</StateNote>}
          {subStatsQ.isError && <StateNote testId="state-substats-error" tone="warn">Feil: {(subStatsQ.error as Error).message}</StateNote>}
          {subs && (
            <>
              <div className="flex justify-center">
                <Donut
                  value={subs.total > 0 ? Math.round((subs.active / subs.total) * 100) : 0}
                  label={`${subs.total > 0 ? Math.round((subs.active / subs.total) * 100) : 0}%`}
                  sub="AKTIVE"
                  color={accent.hex}
                />
              </div>
              <ul className="text-[12px] mt-3 space-y-1.5" data-testid="list-status-fordeling">
                {[
                  { c: "bg-emerald-700", l: "Aktive", v: subs.active, key: "aktive" },
                  { c: "bg-amber-500", l: "Pauset", v: subs.paused, key: "pauset" },
                  { c: "bg-rose-500", l: "Fakturahold", v: subs.onHold, key: "on-hold" },
                  { c: "bg-slate-400", l: "Kansellert", v: subs.cancelled, key: "kansellert" },
                ].map((s) => (
                  <li key={s.key} className="flex items-center justify-between" data-testid={`status-${s.key}`}>
                    <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                    <span className="text-slate-500 tabular-nums">{s.v}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Omsetnings-trend" subtitle="Siste 12 mnd (kNOK)" className="col-span-1">
          {revenue && <Bars data={revenue.current.map((v) => Math.round(v / 1000))} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 1))} highlight={revenue.current.length - 1} height={140} />}
          {revenue && <div className="text-[11px] text-slate-500 text-center mt-2">Siste mnd: <span className="font-semibold text-slate-800" data-testid="text-last-month-revenue">{Math.round(revenue.current[revenue.current.length - 1] / 1000)}k</span></div>}
        </Card>
        <Card title="Ordre-tilvekst" subtitle="Siste 12 mnd" className="col-span-1">
          {revenue && <Bars data={revenue.currentOrders} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 1))} highlight={revenue.currentOrders.length - 1} height={140} />}
          {revenue && <div className="text-[11px] text-slate-500 text-center mt-2">Siste mnd: <span className="font-semibold text-slate-800" data-testid="text-last-month-orders">{revenue.currentOrders[revenue.currentOrders.length - 1]}</span> ordre</div>}
        </Card>
        <Card title="Pipeline-helse" subtitle="Abonnement-motor sanntid">
          {subStatsQ.isLoading && <StateNote testId="state-pipeline-loading">Henter…</StateNote>}
          {subs && (
            <>
              <ul className="space-y-2 text-[12px] text-slate-600" data-testid="list-pipeline-status">
                <li className="flex items-center justify-between">
                  <span>Forventet inn (30 d)</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-expected-30d">{formatNok(Math.round(subs.expectedNext30DaysOre / 100))} kr</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Fornyings-ordre (30 d)</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-renewals-30d">{subs.renewalsLast30Days}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Suksess-rate fornying</span>
                  <span className={`font-semibold tabular-nums ${subs.renewalSuccessRate >= 90 ? "text-emerald-600" : subs.renewalSuccessRate >= 70 ? "text-amber-600" : "text-rose-600"}`} data-testid="text-renewal-success">{subs.renewalSuccessRate}%</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Snitt fornyinger / abo</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-renewals">{subs.avgRenewals}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Snitt levetid (dager)</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-duration">{subs.avgDurationDays}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Snitt CLV (abo-kunder)</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-clv">{formatNok(Math.round(subs.avgClv / 100))} kr</span>
                </li>
              </ul>
              <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                {subs.active === 0
                  ? "Ingen aktive abonnementer ennå. Tall fylles inn etter første abo-ordre."
                  : `${champions} champions og ${loyal} loyal-kunder klare for abo-utrulling.`}
              </div>
            </>
          )}
        </Card>
      </div>

      <AlleAbonnementerSeksjon />

      <Card title="At-risk-abonnementer — prioritert oppfølging"
        subtitle={atRiskQ.isSuccess ? `${churnRows.length} abo som krever handling` : "Henter…"}
        action={<button className={`text-[11px] ${accent.text}`} onClick={goto("kunder")} data-testid="link-all-customers">Se alle kunder →</button>}
      >
        {atRiskQ.isLoading && <StateNote testId="state-churn-loading">Henter…</StateNote>}
        {atRiskQ.isError && <StateNote testId="state-churn-error" tone="warn">Feil: {(atRiskQ.error as Error).message}</StateNote>}
        {atRiskQ.isSuccess && churnRows.length === 0 && (
          <StateNote testId="state-churn-empty">
            Ingen abonnementer i risiko-sone. Alt løper som det skal.
          </StateNote>
        )}
        {churnRows.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kunde</th>
                <th className="text-left">Status</th>
                <th className="text-right">Sist hendelse</th>
                <th className="text-right">Risiko-score</th>
                <th className="text-right">Hovedårsak</th>
                <th className="text-right">Trend</th>
                <th className="text-right">Anbefalt grep</th>
              </tr>
            </thead>
            <tbody>
              {(atRiskQ.data || []).map((s, idx) => {
                const r = churnRows[idx];
                if (!r) return null;
                return (
                  <tr
                    key={r.id}
                    className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 focus:outline-none focus:bg-slate-100 transition"
                    onClick={() => setValgtChurn(r, r.id)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setValgtChurn(r, r.id); } }}
                    role="button"
                    tabIndex={0}
                    aria-label={`Åpne risiko-detaljer for ${r.navn}`}
                    data-testid={`row-churn-${r.id}`}
                  >
                    <td className="py-2.5">
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{r.initialer}</div>
                        <span className="font-medium text-slate-800">{r.navn}</span>
                      </div>
                    </td>
                    <td className="text-slate-500" data-testid={`text-status-${r.id}`}>{statusLabel(s.status)}</td>
                    <td className="text-right text-slate-500">{r.siden}</td>
                    <td className="text-right">
                      <span className={`font-semibold tabular-nums ${r.tone === "crit" ? "text-rose-600" : r.tone === "warn" ? "text-amber-600" : "text-blue-600"}`} data-testid={`text-risk-${r.id}`}>{r.risiko}</span>
                    </td>
                    <td className="text-right text-[11px] text-slate-600">{r.arsak}</td>
                    <td className="text-right"><div className="inline-block"><Sparkline data={r.trend} color="#F43F5E" /></div></td>
                    <td className="text-right text-[11px]">{r.grep}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
    {valgtChurn && <ChurnRisikoDetaljDrawerOverlay record={valgtChurn} onClose={() => setValgtChurn(null)} />}
    </>
  );
}
