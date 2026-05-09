import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation, type TFunction } from "react-i18next";
import { useLocation } from "wouter";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, ABO_HUB_TABS } from "./HubTabs";
import { ChurnRisikoDetaljDrawerOverlay, ChurnRisikoRecord } from "./ChurnRisikoDetaljDrawer";
import { AbonnementDetaljDrawer } from "@/components/admin/AbonnementDetaljDrawer";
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
  useDryRunRenewals,
  useForceRunRenewals,
  useRenewalRuns,
  useDunningPipeline,
  useMrrMovement,
  useChurnSplit,
  useCohortRetention,
  useClvTrend,
  usePrefetchInternalSubscription,
  formatNok,
  type AtRiskSubscriptionRow,
  type InternalSubscriptionNextWindow,
  type InternalSubscriptionRow,
  type RenewalRunResult,
  type RenewalRunRow,
  type SubscriptionPlanLite,
  type MrrMovementRow,
  type CohortRetentionRow,
  type ClvTrendRow,
} from "@/hooks/useAdminApi";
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

function subName(s: AtRiskSubscriptionRow, t: TFunction): string {
  const fn = (s.firstName || "").trim();
  const ln = (s.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  if (full) return full;
  if (s.email) return s.email;
  if (s.phone) return s.phone;
  return t("abonnement.engine.unknownCustomer", "Ukjent kunde");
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

function subToChurn(s: AtRiskSubscriptionRow, t: TFunction): ChurnRisikoRecord {
  const daysSinceCancel = s.cancelledDate ? Math.floor((Date.now() - new Date(s.cancelledDate).getTime()) / 86400000) : null;
  const score = s.status === "on-hold" ? 90
    : s.cancelAtPeriodEnd ? 75
    : s.status === "paused" ? 55
    : s.status === "pending-cancel" ? 80
    : daysSinceCancel != null && daysSinceCancel <= 7 ? 70
    : 45;
  const tone: ChurnRisikoRecord["tone"] = score >= 75 ? "crit" : score >= 55 ? "warn" : "info";
  const arsak = s.status === "on-hold" ? t("abonnement.engine.churnReasonOnHold", "Mislykket fornying — fakturahold")
    : s.cancelAtPeriodEnd ? t("abonnement.engine.churnReasonCancel", "Sagt opp — løper ut etter neste periode")
    : s.status === "paused" ? t("abonnement.engine.churnReasonPaused", "Pauset av kunden")
    : s.status === "pending-cancel" ? t("abonnement.engine.churnReasonPending", "Avventer kansellering")
    : daysSinceCancel != null ? t("abonnement.engine.churnReasonCancelledDays", "Kansellert for {{days}} dager siden", { days: daysSinceCancel })
    : t("abonnement.engine.churnReasonUnknown", "Avvik i abonnement");
  const periode = s.billingPeriod === "month" ? t("abonnement.engine.periodMonth", "Mnd") : s.billingPeriod === "year" ? t("abonnement.engine.periodYear", "År") : s.billingPeriod === "week" ? t("abonnement.engine.periodWeek", "Uke") : "—";
  const nokVal = s.recurringAmount != null ? Math.round(s.recurringAmount / 100) : 0;
  const grep = s.status === "on-hold" ? t("abonnement.engine.churnActionOnHold", "Manuell betalingsforsøk")
    : s.cancelAtPeriodEnd ? t("abonnement.engine.churnActionWinback", "Win-back: 15 % rabatt")
    : s.status === "paused" ? t("abonnement.engine.churnActionPaused", "Fornyings-påminnelse")
    : t("abonnement.engine.churnActionDefault", "Personlig oppfølging");
  return {
    id: s.id,
    navn: subName(s, t),
    initialer: subInitials(s),
    plan: s.planId ? `Plan ${s.planId.slice(0, 6)}` : `${periode} · ${formatNok(nokVal)} kr`,
    siden: s.cancelledDate
      ? new Date(s.cancelledDate).toLocaleDateString("nb-NO")
      : s.nextBillingAt
        ? `${t("abonnement.engine.churnNext", "Neste")}: ${new Date(s.nextBillingAt).toLocaleDateString("nb-NO")}`
        : s.startDate
          ? `${t("abonnement.engine.churnStart", "Start")}: ${new Date(s.startDate).toLocaleDateString("nb-NO")}`
          : "—",
    risiko: score,
    tone,
    arsak,
    trend: [10, 8, 6, 4, 4, 3, 2],
    grep,
  };
}

function statusLabel(s: string, t: TFunction): string {
  switch (s) {
    case "active": return t("abonnement.statusLabels.active", "Aktiv");
    case "on-hold": return t("abonnement.statusLabels.onHold", "Fakturahold");
    case "paused": return t("abonnement.statusLabels.paused", "Pauset");
    case "pending-cancel": return t("abonnement.statusLabels.pendingCancel", "Avventer oppsigelse");
    case "cancelled": return t("abonnement.statusLabels.cancelled", "Kansellert");
    case "expired": return t("abonnement.statusLabels.expired", "Utløpt");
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

function getStatusFilters(t: TFunction): { id: string; label: string }[] {
  return [
    { id: "active", label: t("abonnement.statusLabels.active", "Aktiv") },
    { id: "paused", label: t("abonnement.statusLabels.paused", "Pauset") },
    { id: "on-hold", label: t("abonnement.statusLabels.onHold", "Fakturahold") },
    { id: "cancelled", label: t("abonnement.statusLabels.cancelled", "Kansellert") },
    { id: "expired", label: t("abonnement.statusLabels.expired", "Utløpt") },
    // Task #1869 — virtuelt klient-side filter: ufrivillig churn
    // (status='expired' ELLER status='cancelled' & cape=false). Backend
    // har ikke et eget endepunkt for dette ennå — vi henter bare
    // cancelled+expired og filtrerer `cancelAtPeriodEnd` lokalt.
    { id: "involuntary", label: t("abonnement.statusLabels.involuntary", "Kun ufrivillig churn") },
  ];
}

function getWindowFilters(t: TFunction): { id: InternalSubscriptionNextWindow; label: string }[] {
  return [
    { id: "today", label: t("abonnement.engine.windowToday", "I dag") },
    { id: "next7", label: t("abonnement.engine.windowNext7", "Neste 7 d") },
    { id: "next30", label: t("abonnement.engine.windowNext30", "Neste 30 d") },
    { id: "overdue", label: t("abonnement.engine.windowOverdue", "Forsinket") },
  ];
}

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

function rowName(s: InternalSubscriptionRow, t: TFunction): string {
  const fn = (s.firstName || "").trim();
  const ln = (s.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  if (full) return full;
  if (s.email) return s.email;
  if (s.phone) return s.phone;
  return t("abonnement.engine.unknownCustomer", "Ukjent kunde");
}

function periodLabel(unit: string | null, t: TFunction): string {
  if (!unit) return "—";
  switch (unit) {
    case "day": return t("abonnement.periodLabels.day", "dag");
    case "week": return t("abonnement.periodLabels.week", "uke");
    case "month": return t("abonnement.periodLabels.month", "mnd");
    case "year": return t("abonnement.periodLabels.year", "år");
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

function formatMrr(s: InternalSubscriptionRow, t: TFunction): string {
  if (s.recurringAmount == null) return "—";
  const kr = Math.round(s.recurringAmount / 100);
  return `${formatNok(kr)} kr / ${periodLabel(s.billingPeriod, t)}`;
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

function StateRow({ children, testId, colSpan = 8 }: { children: React.ReactNode; testId: string; colSpan?: number }) {
  return (
    <tr><td colSpan={colSpan} className="py-6 text-center text-[12px] text-slate-500" data-testid={testId}>{children}</td></tr>
  );
}

// CSV-eskaping iht. RFC 4180 — wrapp i hermetegn hvis verdien inneholder
// komma, semikolon, linjeskift eller hermetegn. UTF-8 BOM legges til ved
// blob-bygging slik at Excel åpner Bokmål-tegn riktig.
function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// Task #1868 — Eksport gjøres nå via redirect til serverens streamede
// CSV-endepunkt (`/api/admin/subscriptions/export`). Tidligere page-loop
// over `/api/admin/internal-subscriptions` lastet hele resultatet i
// nettleser-RAM før den la den i en Blob — dårlig på 50k+ rader og
// sårbar for race-conditions hvis listen endret seg under nedlastingen.
// Server-side streaming gir konstant minnebruk + avbryt-bar nedlasting.
function exportSubscriptionsCsv(filters: {
  status?: string;
  planId?: string;
  search?: string;
  nextWindow?: InternalSubscriptionNextWindow;
}): void {
  const qs = new URLSearchParams();
  if (filters.status) qs.set("status", filters.status);
  if (filters.planId) qs.set("planId", filters.planId);
  if (filters.search) qs.set("search", filters.search);
  if (filters.nextWindow) qs.set("nextWindow", filters.nextWindow);
  // Bruk samme-fane navigasjon mot et `Content-Disposition: attachment`-svar
  // — nettleseren håndterer da nedlastingen uten å forlate admin-panelet.
  window.location.href = `/api/admin/subscriptions/export?${qs.toString()}`;
}

// =====================================================================
// Task #1869 — Stacked bars for MRR-movement (egen helper fordi
// _shell.Bars kun støtter én serie). Renderer 4 stable serier per
// måned + en signert net-linje under. Tooltip via title-attributtet
// holder DOM-en lett uten å dra inn et chart-bibliotek.
// =====================================================================
const MRR_COLORS = {
  newMrr: "#10B981",       // emerald — positivt
  expansion: "#3B82F6",    // blue — positivt
  contraction: "#F59E0B",  // amber — negativt (vises under akse)
  churn: "#F43F5E",        // rose — negativt
};

function StackedMrrBars({ rows, height = 160 }: { rows: MrrMovementRow[]; height?: number }) {
  // Vi tegner positive serier oppover (ny + ekspansjon) og negative
  // nedover (kontraksjon + churn) fra felles 0-akse. Skalering på
  // største absolutt-verdi i hele perioden så månedene er sammenlignbare.
  const maxAbs = Math.max(
    1,
    ...rows.map((r) => Math.max(
      r.newMrrOre + r.expansionMrrOre,
      r.contractionMrrOre + r.churnMrrOre,
    )),
  );
  // Halve høyden brukes hver vei.
  const half = Math.floor(height / 2);
  return (
    <div className="w-full" data-testid="chart-mrr-movement">
      <div className="flex items-stretch gap-1.5" style={{ height }}>
        {rows.map((r) => {
          const newH = (r.newMrrOre / maxAbs) * half;
          const expH = (r.expansionMrrOre / maxAbs) * half;
          const conH = (r.contractionMrrOre / maxAbs) * half;
          const churnH = (r.churnMrrOre / maxAbs) * half;
          const tip = `${r.month}\n+ Ny: ${formatNok(Math.round(r.newMrrOre / 100))} kr\n+ Ekspansjon: ${formatNok(Math.round(r.expansionMrrOre / 100))} kr\n− Kontraksjon: ${formatNok(Math.round(r.contractionMrrOre / 100))} kr\n− Churn: ${formatNok(Math.round(r.churnMrrOre / 100))} kr\n= Netto: ${formatNok(Math.round(r.netMrrOre / 100))} kr`;
          return (
            <div key={r.month} className="flex-1 flex flex-col items-stretch" title={tip} data-testid={`bar-mrr-${r.month}`}>
              <div className="flex flex-col justify-end" style={{ height: half }}>
                <div style={{ height: expH, background: MRR_COLORS.expansion }} />
                <div style={{ height: newH, background: MRR_COLORS.newMrr }} />
              </div>
              <div className="border-t border-slate-300" />
              <div className="flex flex-col justify-start" style={{ height: half }}>
                <div style={{ height: churnH, background: MRR_COLORS.churn }} />
                <div style={{ height: conH, background: MRR_COLORS.contraction }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 mt-2">
        {rows.map((r) => (
          <div key={r.month} className="flex-1 text-center text-[10px] text-slate-500">{r.month.slice(5)}</div>
        ))}
      </div>
    </div>
  );
}

function MrrMovementCard() {
  const { t } = useTranslation();
  const q = useMrrMovement(12);
  const rows = q.data?.rows ?? [];
  const last = rows[rows.length - 1];
  return (
    <Card
      title={t("abonnement.engine.mrrMovementTitle", "MRR-bevegelse")}
      subtitle={t("abonnement.engine.mrrMovementSub", "Ny + ekspansjon vs kontraksjon + churn (siste 12 mnd)")}
      action={
        <div className="flex gap-3 text-[10px] text-slate-500">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: MRR_COLORS.newMrr }} />{t("abonnement.engine.mrrLegendNew", "Ny")}</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: MRR_COLORS.expansion }} />{t("abonnement.engine.mrrLegendExpansion", "Ekspansjon")}</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: MRR_COLORS.contraction }} />{t("abonnement.engine.mrrLegendContraction", "Kontraksjon")}</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: MRR_COLORS.churn }} />{t("abonnement.engine.mrrLegendChurn", "Churn")}</span>
        </div>
      }
    >
      {q.isLoading && <StateNote testId="state-mrr-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && <StateNote testId="state-mrr-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {q.isSuccess && rows.length === 0 && (
        <StateNote testId="state-mrr-empty">{t("abonnement.engine.mrrEmpty", "Ingen MRR-bevegelse registrert ennå.")}</StateNote>
      )}
      {rows.length > 0 && <StackedMrrBars rows={rows} />}
      {last && (
        <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
          <span>{t("abonnement.engine.mrrLatestMonth", "Siste måned")} ({last.month}):</span>
          <span className={`font-semibold tabular-nums ${last.netMrrOre >= 0 ? "text-emerald-600" : "text-rose-600"}`} data-testid="text-mrr-net">
            {last.netMrrOre >= 0 ? "+" : "−"}{formatNok(Math.round(Math.abs(last.netMrrOre) / 100))} kr {t("abonnement.engine.mrrNet", "netto")}
          </span>
        </div>
      )}
    </Card>
  );
}

function ChurnSplitCard() {
  const { t } = useTranslation();
  const q = useChurnSplit(30);
  const data = q.data;
  const total = (data?.voluntary ?? 0) + (data?.involuntary ?? 0);
  const volPct = total > 0 ? Math.round(((data?.voluntary ?? 0) / total) * 100) : 0;
  const invPct = total > 0 ? 100 - volPct : 0;
  return (
    <Card
      title={t("abonnement.engine.churnSplitTitle", "Frivillig vs ufrivillig churn")}
      subtitle={t("abonnement.engine.churnSplitSub", "Siste 30 dager")}
    >
      {q.isLoading && <StateNote testId="state-churn-split-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && <StateNote testId="state-churn-split-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {data && (
        <>
          <div className="flex items-center justify-between text-[12px] text-slate-600 mb-2">
            <span>{total} {t("abonnement.engine.churnSplitTotal", "kanselleringer")}</span>
            <span className="text-slate-500">{formatNok(Math.round(((data.voluntaryRevenueOre ?? 0) + (data.involuntaryRevenueOre ?? 0)) / 100))} kr {t("abonnement.engine.mrrAtRisk", "MRR berørt")}</span>
          </div>
          <div className="w-full h-3 rounded-full overflow-hidden bg-slate-100 flex" data-testid="bar-churn-split">
            <div className="h-full bg-amber-500" style={{ width: `${volPct}%` }} title={`Frivillig ${volPct}%`} />
            <div className="h-full bg-rose-600" style={{ width: `${invPct}%` }} title={`Ufrivillig ${invPct}%`} />
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3 text-[12px]">
            <div className="border border-amber-200 bg-amber-50/60 rounded-md p-2.5" data-testid="card-voluntary">
              <div className="text-[10px] uppercase tracking-wider text-amber-700">{t("abonnement.engine.churnVoluntary", "Frivillig")}</div>
              <div className="text-[18px] font-semibold text-amber-800 tabular-nums">{data.voluntary}</div>
              <div className="text-[11px] text-amber-700/80">{formatNok(Math.round(data.voluntaryRevenueOre / 100))} kr</div>
              <div className="text-[10px] text-amber-700/70 mt-1">{t("abonnement.engine.churnVoluntaryHint", "Kunden sa opp — vinn dem tilbake.")}</div>
            </div>
            <div className="border border-rose-200 bg-rose-50/60 rounded-md p-2.5" data-testid="card-involuntary">
              <div className="text-[10px] uppercase tracking-wider text-rose-700">{t("abonnement.engine.churnInvoluntary", "Ufrivillig")}</div>
              <div className="text-[18px] font-semibold text-rose-800 tabular-nums">{data.involuntary}</div>
              <div className="text-[11px] text-rose-700/80">{formatNok(Math.round(data.involuntaryRevenueOre / 100))} kr</div>
              <div className="text-[10px] text-rose-700/70 mt-1">{t("abonnement.engine.churnInvoluntaryHint", "Mislykket betaling — manuell oppfølging.")}</div>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

function CohortRetentionCard() {
  const { t } = useTranslation();
  const q = useCohortRetention(6);
  const rows = q.data?.rows ?? [];
  // Heatmap-celler — fargestyrke skalerer på %-retensjon, ikke absolutt antall.
  const cellClass = (pct: number): string => {
    if (pct >= 90) return "bg-emerald-600 text-white";
    if (pct >= 75) return "bg-emerald-400 text-white";
    if (pct >= 50) return "bg-emerald-200 text-emerald-900";
    if (pct >= 25) return "bg-amber-200 text-amber-900";
    if (pct > 0) return "bg-rose-200 text-rose-900";
    return "bg-slate-100 text-slate-400";
  };
  return (
    <Card
      title={t("abonnement.engine.cohortTitle", "Kohort-retensjon")}
      subtitle={t("abonnement.engine.cohortSub", "Andel aktive abo per måned siden start")}
    >
      {q.isLoading && <StateNote testId="state-cohort-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && <StateNote testId="state-cohort-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {q.isSuccess && rows.length === 0 && (
        <StateNote testId="state-cohort-empty">{t("abonnement.engine.cohortEmpty", "Ingen kohorter ennå — venter på første abo.")}</StateNote>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="text-[11px] w-full" data-testid="table-cohort-retention">
            <thead>
              <tr className="text-slate-500">
                <th className="text-left py-1 pr-2">{t("abonnement.engine.cohortMonth", "Kohort")}</th>
                <th className="text-right pr-3">N</th>
                {Array.from({ length: q.data?.months ?? 6 }).map((_, i) => (
                  <th key={i} className="text-center px-1">M{i}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r: CohortRetentionRow) => (
                <tr key={r.cohortMonth} className="border-t border-slate-100" data-testid={`row-cohort-${r.cohortMonth}`}>
                  <td className="py-1 pr-2 text-slate-700 tabular-nums">{r.cohortMonth}</td>
                  <td className="text-right pr-3 text-slate-500 tabular-nums">{r.cohortSize}</td>
                  {Array.from({ length: q.data?.months ?? 6 }).map((_, i) => {
                    const retained = r.retained[i];
                    if (retained === undefined) {
                      return <td key={i} className="px-0.5"><div className="h-6" /></td>;
                    }
                    const pct = r.cohortSize > 0 ? Math.round((retained / r.cohortSize) * 100) : 0;
                    return (
                      <td key={i} className="px-0.5">
                        <div
                          className={`h-6 rounded text-center text-[10px] font-medium grid place-items-center ${cellClass(pct)}`}
                          title={`${retained} av ${r.cohortSize} (${pct}%)`}
                        >{pct}%</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function ClvTrendCard() {
  const { t } = useTranslation();
  const q = useClvTrend(12);
  const rows = q.data?.rows ?? [];
  const series = rows.map((r: ClvTrendRow) => Math.round(r.avgClvOre / 100));
  const labels = rows.map((r) => r.cohortMonth.slice(5));
  return (
    <Card
      title={t("abonnement.engine.clvTrendTitle", "CLV-trend per kohort")}
      subtitle={t("abonnement.engine.clvTrendSub", "Snitt-CLV (kr) for abo-kunder etter kohort-måned")}
    >
      {q.isLoading && <StateNote testId="state-clv-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && <StateNote testId="state-clv-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {q.isSuccess && rows.length === 0 && (
        <StateNote testId="state-clv-empty">{t("abonnement.engine.clvEmpty", "Ingen CLV-data ennå.")}</StateNote>
      )}
      {rows.length > 0 && (
        <>
          <LineChart series={series} labels={labels} color={accent.hex} />
          <div className="text-[11px] text-slate-500 text-center mt-2">
            {t("abonnement.engine.clvLatest", "Siste kohort")} ({rows[rows.length - 1].cohortMonth}):
            <span className="font-semibold text-slate-800 ml-1" data-testid="text-clv-latest">
              {formatNok(series[series.length - 1] || 0)} kr
            </span>
            <span className="text-slate-400 ml-1">· N = {rows[rows.length - 1].cohortSize}</span>
          </div>
        </>
      )}
    </Card>
  );
}

// =====================================================================
// Task #1869 — Stacked bars for MRR-movement (egen helper fordi
// _shell.Bars kun støtter én serie). Renderer 4 stable serier per
// måned + en signert net-linje under. Tooltip via title-attributtet
// holder DOM-en lett uten å dra inn et chart-bibliotek.
// =====================================================================
const MRR_COLORS = {
  newMrr: "#10B981",       // emerald — positivt
  expansion: "#3B82F6",    // blue — positivt
  contraction: "#F59E0B",  // amber — negativt (vises under akse)
  churn: "#F43F5E",        // rose — negativt
};

function StackedMrrBars({ rows, height = 160 }: { rows: MrrMovementRow[]; height?: number }) {
  // Vi tegner positive serier oppover (ny + ekspansjon) og negative
  // nedover (kontraksjon + churn) fra felles 0-akse. Skalering på
  // største absolutt-verdi i hele perioden så månedene er sammenlignbare.
  const maxAbs = Math.max(
    1,
    ...rows.map((r) => Math.max(
      r.newMrrOre + r.expansionMrrOre,
      r.contractionMrrOre + r.churnMrrOre,
    )),
  );
  // Halve høyden brukes hver vei.
  const half = Math.floor(height / 2);
  return (
    <div className="w-full" data-testid="chart-mrr-movement">
      <div className="flex items-stretch gap-1.5" style={{ height }}>
        {rows.map((r) => {
          const newH = (r.newMrrOre / maxAbs) * half;
          const expH = (r.expansionMrrOre / maxAbs) * half;
          const conH = (r.contractionMrrOre / maxAbs) * half;
          const churnH = (r.churnMrrOre / maxAbs) * half;
          const tip = `${r.month}\n+ Ny: ${formatNok(Math.round(r.newMrrOre / 100))} kr\n+ Ekspansjon: ${formatNok(Math.round(r.expansionMrrOre / 100))} kr\n− Kontraksjon: ${formatNok(Math.round(r.contractionMrrOre / 100))} kr\n− Churn: ${formatNok(Math.round(r.churnMrrOre / 100))} kr\n= Netto: ${formatNok(Math.round(r.netMrrOre / 100))} kr`;
          return (
            <div key={r.month} className="flex-1 flex flex-col items-stretch" title={tip} data-testid={`bar-mrr-${r.month}`}>
              <div className="flex flex-col justify-end" style={{ height: half }}>
                <div style={{ height: expH, background: MRR_COLORS.expansion }} />
                <div style={{ height: newH, background: MRR_COLORS.newMrr }} />
              </div>
              <div className="border-t border-slate-300" />
              <div className="flex flex-col justify-start" style={{ height: half }}>
                <div style={{ height: churnH, background: MRR_COLORS.churn }} />
                <div style={{ height: conH, background: MRR_COLORS.contraction }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 mt-2">
        {rows.map((r) => (
          <div key={r.month} className="flex-1 text-center text-[10px] text-slate-500">{r.month.slice(5)}</div>
        ))}
      </div>
    </div>
  );
}

function MrrMovementCard() {
  const { t } = useTranslation();
  const q = useMrrMovement(12);
  const rows = q.data?.rows ?? [];
  const last = rows[rows.length - 1];
  return (
    <Card
      title={t("abonnement.engine.mrrMovementTitle", "MRR-bevegelse")}
      subtitle={t("abonnement.engine.mrrMovementSub", "Ny + ekspansjon vs kontraksjon + churn (siste 12 mnd)")}
      action={
        <div className="flex gap-3 text-[10px] text-slate-500">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: MRR_COLORS.newMrr }} />{t("abonnement.engine.mrrLegendNew", "Ny")}</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: MRR_COLORS.expansion }} />{t("abonnement.engine.mrrLegendExpansion", "Ekspansjon")}</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: MRR_COLORS.contraction }} />{t("abonnement.engine.mrrLegendContraction", "Kontraksjon")}</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: MRR_COLORS.churn }} />{t("abonnement.engine.mrrLegendChurn", "Churn")}</span>
        </div>
      }
    >
      {q.isLoading && <StateNote testId="state-mrr-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && <StateNote testId="state-mrr-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {q.isSuccess && rows.length === 0 && (
        <StateNote testId="state-mrr-empty">{t("abonnement.engine.mrrEmpty", "Ingen MRR-bevegelse registrert ennå.")}</StateNote>
      )}
      {rows.length > 0 && <StackedMrrBars rows={rows} />}
      {last && (
        <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
          <span>{t("abonnement.engine.mrrLatestMonth", "Siste måned")} ({last.month}):</span>
          <span className={`font-semibold tabular-nums ${last.netMrrOre >= 0 ? "text-emerald-600" : "text-rose-600"}`} data-testid="text-mrr-net">
            {last.netMrrOre >= 0 ? "+" : "−"}{formatNok(Math.round(Math.abs(last.netMrrOre) / 100))} kr {t("abonnement.engine.mrrNet", "netto")}
          </span>
        </div>
      )}
    </Card>
  );
}

function ChurnSplitCard() {
  const { t } = useTranslation();
  const q = useChurnSplit(30);
  const data = q.data;
  const total = (data?.voluntary ?? 0) + (data?.involuntary ?? 0);
  const volPct = total > 0 ? Math.round(((data?.voluntary ?? 0) / total) * 100) : 0;
  const invPct = total > 0 ? 100 - volPct : 0;
  return (
    <Card
      title={t("abonnement.engine.churnSplitTitle", "Frivillig vs ufrivillig churn")}
      subtitle={t("abonnement.engine.churnSplitSub", "Siste 30 dager")}
    >
      {q.isLoading && <StateNote testId="state-churn-split-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && <StateNote testId="state-churn-split-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {data && (
        <>
          <div className="flex items-center justify-between text-[12px] text-slate-600 mb-2">
            <span>{total} {t("abonnement.engine.churnSplitTotal", "kanselleringer")}</span>
            <span className="text-slate-500">{formatNok(Math.round(((data.voluntaryRevenueOre ?? 0) + (data.involuntaryRevenueOre ?? 0)) / 100))} kr {t("abonnement.engine.mrrAtRisk", "MRR berørt")}</span>
          </div>
          <div className="w-full h-3 rounded-full overflow-hidden bg-slate-100 flex" data-testid="bar-churn-split">
            <div className="h-full bg-amber-500" style={{ width: `${volPct}%` }} title={`Frivillig ${volPct}%`} />
            <div className="h-full bg-rose-600" style={{ width: `${invPct}%` }} title={`Ufrivillig ${invPct}%`} />
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3 text-[12px]">
            <div className="border border-amber-200 bg-amber-50/60 rounded-md p-2.5" data-testid="card-voluntary">
              <div className="text-[10px] uppercase tracking-wider text-amber-700">{t("abonnement.engine.churnVoluntary", "Frivillig")}</div>
              <div className="text-[18px] font-semibold text-amber-800 tabular-nums">{data.voluntary}</div>
              <div className="text-[11px] text-amber-700/80">{formatNok(Math.round(data.voluntaryRevenueOre / 100))} kr</div>
              <div className="text-[10px] text-amber-700/70 mt-1">{t("abonnement.engine.churnVoluntaryHint", "Kunden sa opp — vinn dem tilbake.")}</div>
            </div>
            <div className="border border-rose-200 bg-rose-50/60 rounded-md p-2.5" data-testid="card-involuntary">
              <div className="text-[10px] uppercase tracking-wider text-rose-700">{t("abonnement.engine.churnInvoluntary", "Ufrivillig")}</div>
              <div className="text-[18px] font-semibold text-rose-800 tabular-nums">{data.involuntary}</div>
              <div className="text-[11px] text-rose-700/80">{formatNok(Math.round(data.involuntaryRevenueOre / 100))} kr</div>
              <div className="text-[10px] text-rose-700/70 mt-1">{t("abonnement.engine.churnInvoluntaryHint", "Mislykket betaling — manuell oppfølging.")}</div>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

function CohortRetentionCard() {
  const { t } = useTranslation();
  const q = useCohortRetention(6);
  const rows = q.data?.rows ?? [];
  // Heatmap-celler — fargestyrke skalerer på %-retensjon, ikke absolutt antall.
  const cellClass = (pct: number): string => {
    if (pct >= 90) return "bg-emerald-600 text-white";
    if (pct >= 75) return "bg-emerald-400 text-white";
    if (pct >= 50) return "bg-emerald-200 text-emerald-900";
    if (pct >= 25) return "bg-amber-200 text-amber-900";
    if (pct > 0) return "bg-rose-200 text-rose-900";
    return "bg-slate-100 text-slate-400";
  };
  return (
    <Card
      title={t("abonnement.engine.cohortTitle", "Kohort-retensjon")}
      subtitle={t("abonnement.engine.cohortSub", "Andel aktive abo per måned siden start")}
    >
      {q.isLoading && <StateNote testId="state-cohort-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && <StateNote testId="state-cohort-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {q.isSuccess && rows.length === 0 && (
        <StateNote testId="state-cohort-empty">{t("abonnement.engine.cohortEmpty", "Ingen kohorter ennå — venter på første abo.")}</StateNote>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="text-[11px] w-full" data-testid="table-cohort-retention">
            <thead>
              <tr className="text-slate-500">
                <th className="text-left py-1 pr-2">{t("abonnement.engine.cohortMonth", "Kohort")}</th>
                <th className="text-right pr-3">N</th>
                {Array.from({ length: q.data?.months ?? 6 }).map((_, i) => (
                  <th key={i} className="text-center px-1">M{i}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r: CohortRetentionRow) => (
                <tr key={r.cohortMonth} className="border-t border-slate-100" data-testid={`row-cohort-${r.cohortMonth}`}>
                  <td className="py-1 pr-2 text-slate-700 tabular-nums">{r.cohortMonth}</td>
                  <td className="text-right pr-3 text-slate-500 tabular-nums">{r.cohortSize}</td>
                  {Array.from({ length: q.data?.months ?? 6 }).map((_, i) => {
                    const retained = r.retained[i];
                    if (retained === undefined) {
                      return <td key={i} className="px-0.5"><div className="h-6" /></td>;
                    }
                    const pct = r.cohortSize > 0 ? Math.round((retained / r.cohortSize) * 100) : 0;
                    return (
                      <td key={i} className="px-0.5">
                        <div
                          className={`h-6 rounded text-center text-[10px] font-medium grid place-items-center ${cellClass(pct)}`}
                          title={`${retained} av ${r.cohortSize} (${pct}%)`}
                        >{pct}%</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function ClvTrendCard() {
  const { t } = useTranslation();
  const q = useClvTrend(12);
  const rows = q.data?.rows ?? [];
  const series = rows.map((r: ClvTrendRow) => Math.round(r.avgClvOre / 100));
  const labels = rows.map((r) => r.cohortMonth.slice(5));
  return (
    <Card
      title={t("abonnement.engine.clvTrendTitle", "CLV-trend per kohort")}
      subtitle={t("abonnement.engine.clvTrendSub", "Snitt-CLV (kr) for abo-kunder etter kohort-måned")}
    >
      {q.isLoading && <StateNote testId="state-clv-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && <StateNote testId="state-clv-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {q.isSuccess && rows.length === 0 && (
        <StateNote testId="state-clv-empty">{t("abonnement.engine.clvEmpty", "Ingen CLV-data ennå.")}</StateNote>
      )}
      {rows.length > 0 && (
        <>
          <LineChart series={series} labels={labels} color={accent.hex} />
          <div className="text-[11px] text-slate-500 text-center mt-2">
            {t("abonnement.engine.clvLatest", "Siste kohort")} ({rows[rows.length - 1].cohortMonth}):
            <span className="font-semibold text-slate-800 ml-1" data-testid="text-clv-latest">
              {formatNok(series[series.length - 1] || 0)} kr
            </span>
            <span className="text-slate-400 ml-1">· N = {rows[rows.length - 1].cohortSize}</span>
          </div>
        </>
      )}
    </Card>
  );
}

function AlleAbonnementerSeksjon({
  onOpenAbo,
}: {
  onOpenAbo: (id: string, customerName: string) => void;
}) {
  const { t } = useTranslation();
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
  // Task #1869 — "involuntary" er et klient-side filter; serveren får
  // ingen status-parameter (vi trenger både cancelled+expired-rader
  // for å derivere det), og vi filtrerer på `cancelAtPeriodEnd` etterpå.
  const isInvoluntaryFilter = statusFilter === "involuntary";
  const listQ = useInternalSubscriptions({
    status: isInvoluntaryFilter ? undefined : (statusFilter ?? undefined),
    planId: planFilterId,
    nextWindow: windowFilter ?? undefined,
    search: debouncedSearch || undefined,
    limit: PAGE_SIZE,
    offset,
  });
  const plansQ = useSubscriptionPlansLite();

  // Klient-side filtrering for multi-plan (backend støtter bare én planId)
  // og for "involuntary"-virtual-filter.
  const filteredRows = useMemo(() => {
    let rows = listQ.data?.rows ?? [];
    if (isInvoluntaryFilter) {
      rows = rows.filter((r) =>
        r.status === "expired" ||
        (r.status === "cancelled" && !r.cancelAtPeriodEnd),
      );
    }
    if (planFilter.length > 1) {
      const set = new Set(planFilter);
      rows = rows.filter((r) => r.planId && set.has(r.planId));
    }
    return rows;
  }, [listQ.data, planFilter, isInvoluntaryFilter]);

  const totalRaw = listQ.data?.total ?? 0;
  // Når vi multi-filtrerer på plan klientsiden er totalen vanskelig å regne
  // ut eksakt — vis "≥ N" så brukeren ikke blir lurt.
  const totalIsApprox = planFilter.length > 1;
  const totalLabel = totalIsApprox ? `≥ ${filteredRows.length}` : String(totalRaw);

  const pauseM = usePauseSubscription();
  const resumeM = useResumeSubscription();
  const skipM = useSkipNextSubscription();
  const cancelM = useCancelSubscription();
  const forceRenewM = useForceRunRenewals();
  const [forceTarget, setForceTarget] = useState<InternalSubscriptionRow | null>(null);
  const prefetchAbo = usePrefetchInternalSubscription();

  // Task #1869 — bulk-select-state. Holdes som Set-i-state for O(1)
  // toggle. Flytende handlings-bar dukker opp når noe er valgt.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState<null | "pause" | "cancel" | "export">(null);
  // Task #1869 — Bulk pause støtter eksplisitt varighet (1/7/30 dager
  // eller "ubestemt"). Bulk cancel viser et lite reason-felt før
  // bekreftelse — lagres i `subscription_events.payload.reason`.
  const [pauseDays, setPauseDays] = useState<number | null>(null);
  const [cancelReason, setCancelReason] = useState<string>("");
  const [showCancelForm, setShowCancelForm] = useState(false);
  const allOnPageSelected = filteredRows.length > 0 && filteredRows.every((r) => selected.has(r.id));
  const someOnPageSelected = filteredRows.some((r) => selected.has(r.id));
  const toggleRowSelected = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  const togglePageSelected = useCallback(() => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const r of filteredRows) next.delete(r.id);
      } else {
        for (const r of filteredRows) next.add(r.id);
      }
      return next;
    });
  }, [allOnPageSelected, filteredRows]);
  const clearSelected = useCallback(() => setSelected(new Set()), []);

  // Task #1869 — Smart tom-tilstand: skill mellom "ingen abo i det
  // hele tatt" og "ingen treff for filteret". Den første gir CTA for
  // å lansere en abo-plan; den andre gir en "nullstill filter"-knapp.
  const hasAnyFilter = !!(statusFilter || planFilter.length > 0 || windowFilter || debouncedSearch);
  const clearAllFilters = useCallback(() => {
    setStatusFilter(null);
    setPlanFilter([]);
    setWindowFilter(null);
    setSearchInput("");
  }, []);

  // Task #1869 — bulk-handlinger med eksplisitte parametre. Pause støtter
  // 1/7/30 dager (eller "ubestemt" = null), cancel støtter en valgfri
  // begrunnelse som lagres i `subscription_events.payload.reason`.
  const runBulk = useCallback(async (
    action: "pause" | "cancel" | "export",
    opts?: { pauseDays?: number | null; cancelReason?: string | null },
  ) => {
    if (selected.size === 0) return;
    setBulkBusy(action);
    const ids = Array.from(selected);
    try {
      if (action === "export") {
        // Eksport for de valgte rad-ene: gjenbruker CSV-bygger ved å
        // filtrere allRows (vi har dem allerede paginert i query-cachen,
        // så vi henter bare detaljen for de valgte ID-ene fra row-listen).
        const selectedRows = filteredRows.filter((r) => selected.has(r.id));
        // Bruk samme header-format som full-eksport.
        const headers = ["abo_id","status","kunde","epost","plan_id","engine","neste_fornying","belop_ore"];
        const lines = [headers.join(",")];
        for (const r of selectedRows) {
          lines.push([
            r.id, r.status, [r.firstName, r.lastName].filter(Boolean).join(" "),
            r.email ?? "", r.planId ?? "", r.engine, r.nextBillingAt ?? "", r.recurringAmount ?? "",
          ].map(csvEscape).join(","));
        }
        const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `abo-utvalg-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
        toast({ title: t("abonnement.engine.bulkExportDone", "Eksportert {{count}} rader", { count: selectedRows.length }) });
      } else if (action === "pause") {
        // Kjør sekvensielt så vi ikke ddos-er adapter — bra nok for typiske 5–50-utvalg.
        const days = opts?.pauseDays ?? null;
        const until = days && days > 0
          ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
          : null;
        let ok = 0, fail = 0;
        for (const id of ids) {
          try { await pauseM.mutateAsync({ id, until }); ok++; } catch { fail++; }
        }
        toast({
          title: t("abonnement.engine.bulkPauseDone", "Pauset {{ok}} av {{total}}", { ok, total: ids.length }),
          description: fail > 0 ? t("abonnement.engine.bulkSomeFailed", "{{fail}} feilet — sjekk hver enkelt rad.", { fail }) : undefined,
          variant: fail > 0 ? "destructive" : undefined,
        });
        clearSelected();
      } else if (action === "cancel") {
        const reason = (opts?.cancelReason ?? "").trim() || null;
        let ok = 0, fail = 0;
        for (const id of ids) {
          try { await cancelM.mutateAsync({ id, atPeriodEnd: true, reason }); ok++; } catch { fail++; }
        }
        toast({
          title: t("abonnement.engine.bulkCancelDone", "Sa opp {{ok}} av {{total}}", { ok, total: ids.length }),
          description: fail > 0 ? t("abonnement.engine.bulkSomeFailed", "{{fail}} feilet — sjekk hver enkelt rad.", { fail }) : undefined,
          variant: fail > 0 ? "destructive" : undefined,
        });
        clearSelected();
      }
    } finally {
      setBulkBusy(null);
    }
  }, [selected, filteredRows, pauseM, cancelM, toast, t, clearSelected]);

  const togglePlan = (id: string) => {
    setPlanFilter((prev) => prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]);
  };

  const runAction = useCallback(async (
    action: "pause" | "resume" | "skip" | "cancel" | "force-renewal",
    row: InternalSubscriptionRow,
  ) => {
    try {
      const name = rowName(row, t);
      if (action === "pause") {
        await pauseM.mutateAsync({ id: row.id });
        toast({ title: t("abonnement.engine.toastPaused", "Abonnement pauset"), description: t("abonnement.engine.toastPausedDesc", "{{name}} er satt på pause.", { name }) });
      } else if (action === "resume") {
        await resumeM.mutateAsync({ id: row.id });
        toast({ title: t("abonnement.engine.toastResumed", "Abonnement gjenopptatt"), description: t("abonnement.engine.toastResumedDesc", "{{name}} løper igjen.", { name }) });
      } else if (action === "skip") {
        await skipM.mutateAsync({ id: row.id });
        toast({ title: t("abonnement.engine.toastSkipped", "Hoppet over neste fornying"), description: t("abonnement.engine.toastSkippedDesc", "Neste runde for {{name}} er hoppet over.", { name }) });
      } else if (action === "cancel") {
        await cancelM.mutateAsync({ id: row.id, atPeriodEnd: true });
        toast({ title: t("abonnement.engine.toastCancelled", "Sagt opp ved periodeslutt"), description: t("abonnement.engine.toastCancelledDesc", "{{name}} avsluttes når inneværende periode er ute.", { name }) });
      } else if (action === "force-renewal") {
        // Krever bekreftelse — åpne modal i stedet for å kjøre direkte.
        setForceTarget(row);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t("abonnement.engine.unknownError", "Ukjent feil");
      toast({ title: t("abonnement.engine.toastActionFailed", "Handlingen feilet"), description: message, variant: "destructive" });
    }
  }, [pauseM, resumeM, skipM, cancelM, toast, t]);

  const confirmForceRenewal = useCallback(async () => {
    if (!forceTarget) return;
    const target = forceTarget;
    setForceTarget(null);
    try {
      const result = await forceRenewM.mutateAsync({ subscriptionId: target.id, force: true });
      const name = rowName(target, t);
      if (result.errors > 0) {
        toast({
          title: t("abonnement.engine.toastForceFailed", "Tving fornying — feilet"),
          description: t("abonnement.engine.toastForceFailedDesc", "{{name}}: {{count}} feil. Sjekk siste-kjøring-loggen.", { name, count: result.errors }),
          variant: "destructive",
        });
      } else if (result.renewed > 0) {
        toast({
          title: t("abonnement.engine.toastForceSuccess", "Fornying tvunget"),
          description: t("abonnement.engine.toastForceSuccessDesc", "{{name}} fornyet for {{amount}} kr.", { name, amount: formatNok(Math.round(result.totalAmountOre / 100)) }),
        });
      } else {
        toast({
          title: t("abonnement.engine.toastForceNone", "Ingen fornying utført"),
          description: t("abonnement.engine.toastForceNoneDesc", "{{name}}: {{count}} hoppet over (ikke klar?).", { name, count: result.skipped }),
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t("abonnement.engine.unknownError", "Ukjent feil");
      toast({ title: t("abonnement.engine.toastForceFailed", "Tving fornying — feilet"), description: message, variant: "destructive" });
    }
  }, [forceTarget, forceRenewM, toast, t]);

  const pageStart = totalRaw === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + PAGE_SIZE, totalRaw);
  const canPrev = offset > 0;
  const canNext = !totalIsApprox && offset + PAGE_SIZE < totalRaw;

  return (
    <Card
      title={t("abonnement.engine.allSubscriptions", "Alle abonnementer")}
      subtitle={listQ.isSuccess ? `${totalLabel} treff · viser ${pageStart}–${pageEnd}` : t("abonnement.engine.fetchingList", "Henter abonnementer…")}
      action={
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t("abonnement.engine.search", "Søk navn, e-post eller telefon")}
            className="text-[12px] px-3 py-1.5 border border-slate-200 rounded-md w-64 focus:outline-none focus:ring-1 focus:ring-blue-500"
            data-testid="input-subscription-search"
          />
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-slate-400 mr-1">{t("abonnement.engine.statusLabel", "Status")}</span>
          <FilterChip active={statusFilter === null} onClick={() => setStatusFilter(null)} testId="chip-status-all">{t("abonnement.engine.all", "Alle")}</FilterChip>
          {getStatusFilters(t).map((f) => (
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
          <span className="text-[10px] uppercase tracking-wider text-slate-400 mr-1">{t("abonnement.engine.renewalLabel", "Fornying")}</span>
          <FilterChip active={windowFilter === null} onClick={() => setWindowFilter(null)} testId="chip-window-any">{t("abonnement.engine.anytime", "Når som helst")}</FilterChip>
          {getWindowFilters(t).map((f) => (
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
            <span className="text-[10px] uppercase tracking-wider text-slate-400 mr-1">{t("abonnement.engine.planLabel", "Plan")}</span>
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
                {t("abonnement.engine.resetFilter", "Nullstill")}
              </button>
            )}
          </div>
        )}
      </div>

      {selected.size > 0 && (
        <div
          className="sticky top-0 z-10 mb-3 flex flex-col gap-2 px-4 py-2.5 rounded-md border border-blue-200 bg-blue-50/80 backdrop-blur"
          data-testid="bulk-action-bar"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12px] text-slate-700">
              <span className="font-semibold tabular-nums" data-testid="text-bulk-count">{selected.size}</span>{" "}
              {t("abonnement.engine.bulkSelected", "valgt")}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => runBulk("export")}
                disabled={bulkBusy !== null}
                className="text-[12px] px-3 py-1.5 border border-slate-300 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50"
                data-testid="button-bulk-export"
              >
                {bulkBusy === "export" ? "…" : t("abonnement.engine.bulkExport", "↧ Eksporter utvalg")}
              </button>
              {/* Pause-varighet velges inline; "Pause" trigger-knappen sender valgt antall dager. */}
              <div className="flex items-center gap-1 border border-amber-300 bg-amber-50 rounded-md px-1 py-1">
                <span className="text-[11px] text-amber-800 px-1">{t("abonnement.engine.bulkPauseDuration", "Pause:")}</span>
                {([
                  { v: 1, l: "1d" },
                  { v: 7, l: "7d" },
                  { v: 30, l: "30d" },
                  { v: null as number | null, l: t("abonnement.engine.bulkPauseUntilResumed", "ubestemt") },
                ] as const).map((opt) => (
                  <button
                    key={opt.l}
                    type="button"
                    onClick={() => setPauseDays(opt.v)}
                    className={`text-[11px] px-2 py-0.5 rounded ${pauseDays === opt.v ? "bg-amber-600 text-white" : "text-amber-800 hover:bg-amber-100"}`}
                    data-testid={`button-bulk-pause-days-${opt.v ?? "indef"}`}
                  >
                    {opt.l}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => runBulk("pause", { pauseDays })}
                  disabled={bulkBusy !== null}
                  className="text-[12px] px-2.5 py-1 ml-1 border border-amber-400 bg-amber-100 text-amber-900 rounded hover:bg-amber-200 disabled:opacity-50 font-medium"
                  data-testid="button-bulk-pause"
                >
                  {bulkBusy === "pause" ? "…" : t("abonnement.engine.bulkPause", "⏸ Pause valgte")}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowCancelForm((v) => !v)}
                disabled={bulkBusy !== null}
                className="text-[12px] px-3 py-1.5 border border-rose-300 bg-rose-50 text-rose-800 rounded-md hover:bg-rose-100 disabled:opacity-50"
                data-testid="button-bulk-cancel"
              >
                {bulkBusy === "cancel" ? "…" : t("abonnement.engine.bulkCancel", "✕ Si opp alle…")}
              </button>
              <button
                type="button"
                onClick={clearSelected}
                disabled={bulkBusy !== null}
                className="text-[12px] px-2 py-1.5 text-slate-500 hover:text-slate-700 disabled:opacity-50"
                data-testid="button-bulk-clear"
                aria-label={t("abonnement.engine.bulkClearAria", "Tøm utvalg")}
              >
                ✕
              </button>
            </div>
          </div>
          {showCancelForm && (
            <div className="flex items-start gap-2 border-t border-blue-200 pt-2" data-testid="bulk-cancel-form">
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder={t("abonnement.engine.bulkCancelReasonPlaceholder", "Begrunnelse (valgfritt — lagres på event)")}
                rows={2}
                maxLength={500}
                className="flex-1 text-[12px] px-2 py-1.5 border border-rose-200 rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-rose-400"
                data-testid="textarea-bulk-cancel-reason"
              />
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(t("abonnement.engine.bulkCancelConfirm", "Si opp {{count}} abonnementer ved periodeslutt?", { count: selected.size }))) {
                    runBulk("cancel", { cancelReason });
                    setShowCancelForm(false);
                    setCancelReason("");
                  }
                }}
                disabled={bulkBusy !== null}
                className="text-[12px] px-3 py-1.5 border border-rose-400 bg-rose-600 text-white rounded-md hover:bg-rose-700 disabled:opacity-50"
                data-testid="button-bulk-cancel-confirm"
              >
                {t("abonnement.engine.bulkCancelConfirmButton", "Bekreft oppsigelse")}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="table-internal-subscriptions">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left w-8 pl-1" onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  className="cursor-pointer"
                  aria-label={t("abonnement.engine.selectAll", "Velg alle på siden")}
                  checked={allOnPageSelected}
                  ref={(el) => { if (el) el.indeterminate = !allOnPageSelected && someOnPageSelected; }}
                  onChange={togglePageSelected}
                  data-testid="checkbox-select-all"
                />
              </th>
              <th className="text-left py-2">{t("abonnement.engine.tableCustomer", "Kunde")}</th>
              <th className="text-left">{t("abonnement.engine.tablePlan", "Plan")}</th>
              <th className="text-left">{t("abonnement.engine.tableStatus", "Status")}</th>
              <th className="text-left">{t("abonnement.engine.tableNextRenewal", "Neste fornying")}</th>
              <th className="text-right">{t("abonnement.engine.tableMrr", "MRR")}</th>
              <th className="text-right">{t("abonnement.engine.tableLastChanged", "Sist endret")}</th>
              <th className="text-right pr-1">{t("abonnement.engine.tableAction", "Handling")}</th>
            </tr>
          </thead>
          <tbody>
            {listQ.isLoading && <StateRow testId="state-list-loading">{t("abonnement.engine.loadingRow", "Henter abonnementer…")}</StateRow>}
            {listQ.isError && <StateRow testId="state-list-error">Feil: {(listQ.error as Error).message}</StateRow>}
            {listQ.isSuccess && filteredRows.length === 0 && (
              <tr>
                <td colSpan={8} className="py-10 text-center" data-testid="state-list-empty">
                  {hasAnyFilter ? (
                    <div className="space-y-3">
                      <div className="text-[12px] text-slate-500">{t("abonnement.engine.emptyFiltered", "Ingen abonnementer matcher filteret.")}</div>
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        className="text-[12px] px-3 py-1.5 border border-slate-300 rounded-md hover:bg-slate-100"
                        data-testid="button-clear-filters"
                      >
                        {t("abonnement.engine.clearFilters", "Nullstill filtre")}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3 max-w-md mx-auto">
                      <div className="text-[14px] font-semibold text-slate-700">{t("abonnement.engine.emptyTitle", "Ingen abonnementer ennå")}</div>
                      <div className="text-[12px] text-slate-500">{t("abonnement.engine.emptyHint", "Lag en plan i Sales Engine, så dukker første abonnement opp her etter første betaling.")}</div>
                    </div>
                  )}
                </td>
              </tr>
            )}
            {filteredRows.map((s) => {
              const isCancelled = s.status === "cancelled" || s.status === "expired";
              const isPaused = s.status === "paused";
              const isSelected = selected.has(s.id);
              const openDrawer = () => onOpenAbo(s.id, rowName(s, t));
              return (
                <tr
                  key={s.id}
                  className={`border-b border-slate-50 last:border-0 hover:bg-slate-50 cursor-pointer focus:outline-none focus:bg-slate-100 transition ${isSelected ? "bg-blue-50/40" : ""}`}
                  onClick={openDrawer}
                  onMouseEnter={() => prefetchAbo(s.id)}
                  onFocus={() => prefetchAbo(s.id)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDrawer(); } }}
                  role="button"
                  tabIndex={0}
                  aria-label={`${t("abonnement.engine.openDetails", "Åpne detaljer for")} ${rowName(s, t)}`}
                  data-testid={`row-subscription-${s.id}`}
                >
                  <td className="pl-1" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      className="cursor-pointer"
                      checked={isSelected}
                      onChange={() => toggleRowSelected(s.id)}
                      aria-label={`${t("abonnement.engine.selectRow", "Velg")} ${rowName(s, t)}`}
                      data-testid={`checkbox-row-${s.id}`}
                    />
                  </td>
                  <td className="py-2.5">
                    <div className="font-medium text-slate-800" data-testid={`text-name-${s.id}`}>{rowName(s, t)}</div>
                    <div className="text-[11px] text-slate-500">{s.email || s.phone || "—"}</div>
                  </td>
                  <td className="text-[12px] text-slate-600" data-testid={`text-plan-${s.id}`}>{planLabel(s.planId, plansQ.data)}</td>
                  <td>
                    <span className={`inline-flex items-center text-[10px] px-2 py-0.5 border rounded-full ${statusBadgeClass(s.status)}`} data-testid={`badge-status-${s.id}`}>
                      {statusLabel(s.status, t)}
                      {s.cancelAtPeriodEnd ? <span className="ml-1 text-[9px] opacity-70">· {t("abonnement.engine.endAtPeriodShort", "slutt v/period")}</span> : null}
                    </span>
                  </td>
                  <td className="text-[12px] text-slate-600" data-testid={`text-next-${s.id}`}>{formatDateNo(s.nextBillingAt)}</td>
                  <td className="text-right text-[12px] text-slate-700 tabular-nums" data-testid={`text-mrr-${s.id}`}>{formatMrr(s, t)}</td>
                  <td className="text-right text-[11px] text-slate-500" data-testid={`text-updated-${s.id}`}>{formatDateNo(s.updatedAt)}</td>
                  <td className="text-right pr-1" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="text-[11px] px-2 py-1 border border-slate-200 rounded-md hover:bg-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                          data-testid={`button-actions-${s.id}`}
                          aria-label={`${t("abonnement.engine.openActions", "Åpne handlinger for")} ${rowName(s, t)}`}
                        >
                          ⋯
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-slate-400">{t("abonnement.engine.quickActions", "Hurtighandlinger")}</DropdownMenuLabel>
                        {isPaused ? (
                          <DropdownMenuItem
                            onSelect={() => runAction("resume", s)}
                            data-testid={`action-resume-${s.id}`}
                          >
                            {t("abonnement.engine.actionResume", "Gjenoppta abonnement")}
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            onSelect={() => runAction("pause", s)}
                            disabled={isCancelled}
                            data-testid={`action-pause-${s.id}`}
                          >
                            {t("abonnement.engine.actionPause", "Pause abonnement")}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onSelect={() => runAction("skip", s)}
                          disabled={isCancelled || isPaused}
                          data-testid={`action-skip-${s.id}`}
                        >
                          {t("abonnement.engine.actionSkip", "Hopp over neste fornying")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => runAction("force-renewal", s)}
                          disabled={isCancelled}
                          data-testid={`action-force-renewal-${s.id}`}
                        >
                          {t("abonnement.engine.actionForceRenewal", "Tving fornying nå")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => runAction("cancel", s)}
                          disabled={isCancelled || (s.cancelAtPeriodEnd ?? false)}
                          className="text-rose-600 focus:text-rose-700"
                          data-testid={`action-cancel-${s.id}`}
                        >
                          {t("abonnement.engine.actionCancel", "Si opp ved periodeslutt")}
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
          {totalRaw === 0 ? t("abonnement.engine.noResults", "Ingen treff") : `${t("abonnement.engine.showing", "Viser")} ${pageStart}–${pageEnd} av ${totalLabel}`}
          {totalIsApprox && <span className="ml-2 text-[10px] uppercase tracking-wider text-amber-600">{t("abonnement.engine.multiPlanActive", "multi-plan filter aktivt")}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            disabled={!canPrev}
            className="px-3 py-1 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="button-page-prev"
          >
            {t("abonnement.engine.prev", "← Forrige")}
          </button>
          <button
            type="button"
            onClick={() => setOffset(offset + PAGE_SIZE)}
            disabled={!canNext}
            className="px-3 py-1 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="button-page-next"
          >
            {t("abonnement.engine.next", "Neste →")}
          </button>
        </div>
      </div>
      <AlertDialog
        open={forceTarget !== null}
        onOpenChange={(open) => { if (!open) setForceTarget(null); }}
      >
        <AlertDialogContent data-testid="dialog-confirm-force-renewal-row">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("abonnement.engine.forceRowTitle", "Tving fornying nå?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {forceTarget ? (
                <>{t("abonnement.engine.forceRowDescription", "Dette vil opprette en ny fornyings-ordre for")} <span className="font-semibold text-slate-800">{rowName(forceTarget, t)}</span> {t("abonnement.engine.forceRowDescription2", "umiddelbart, selv om")} <span className="font-mono">nextBillingAt</span> {t("abonnement.engine.forceRowDescription3", "ligger litt fram i tid. Handlingen kan ikke angres.")}</>
              ) : t("abonnement.engine.forceRowSelectFirst", "Velg et abonnement først.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-confirm-force-cancel">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmForceRenewal}
              className="bg-rose-600 hover:bg-rose-700 text-white"
              data-testid="button-confirm-force-ok"
            >
              {t("abonnement.engine.confirmForceOk", "Ja, kjør fornying")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

// =====================================================================
// Task #387 — Fornyelses-kontroll: dry-run, force-run og kjørings-historikk
// =====================================================================

function formatDateTimeNo(value: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("nb-NO", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function triggerSourceLabel(source: string, t: TFunction): string {
  switch (source) {
    case "scheduler": return t("abonnement.engine.triggerScheduler", "Planlagt");
    case "manual-all": return t("abonnement.engine.triggerManualAll", "Manuell");
    case "manual-dry": return t("abonnement.engine.triggerManualDry", "Dry-run");
    case "manual-single": return t("abonnement.engine.triggerManualSingle", "Manuell · enkelt");
    case "manual-dry-single": return t("abonnement.engine.triggerManualDrySingle", "Dry-run · enkelt");
    case "manual-force-single": return t("abonnement.engine.triggerManualForceSingle", "Tvunget · enkelt");
    default: return source;
  }
}

function PreviewBadge({ status }: { status: "would-renew" | "skipped" | "error" }) {
  const { t } = useTranslation();
  const cls = status === "would-renew"
    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
    : status === "skipped"
      ? "bg-slate-100 text-slate-600 border-slate-200"
      : "bg-rose-50 text-rose-700 border-rose-200";
  const label = status === "would-renew"
    ? t("abonnement.engine.previewWouldRenew", "Ville fornyes")
    : status === "skipped"
      ? t("abonnement.engine.previewSkipped", "Hopper over")
      : t("abonnement.engine.previewError", "Feil");
  return (
    <span className={`inline-flex items-center text-[10px] px-2 py-0.5 border rounded-full ${cls}`}>{label}</span>
  );
}

function DunningPipelineSeksjon() {
  const { t } = useTranslation();
  const q = useDunningPipeline();
  const stageLabel = (s: string): string => {
    switch (s) {
      case "attempt_1": return t("abonnement.engine.dunningStage1", "Forsøk 1");
      case "attempt_2": return t("abonnement.engine.dunningStage2", "Forsøk 2");
      case "attempt_3": return t("abonnement.engine.dunningStage3", "Forsøk 3");
      case "hard_cancel": return t("abonnement.engine.dunningStageCancel", "Kansellert");
      default: return s;
    }
  };
  const fmt = (iso: string | null): string => {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
    } catch {
      return iso;
    }
  };
  return (
    <Card
      title={t("abonnement.engine.dunningTitle", "Dunning-pipeline")}
      subtitle={t("abonnement.engine.dunningSubtitle", "Mislykkede betalinger som er under retry-eskalering (PSP-charge)")}
    >
      {q.isLoading && <StateNote testId="state-dunning-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
      {q.isError && (
        <StateNote testId="state-dunning-error" tone="warn">
          Feil: {(q.error as Error).message}
        </StateNote>
      )}
      {q.isSuccess && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
            <div className="border border-slate-100 rounded p-3" data-testid="metric-dunning-attempt1">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.dunningStage1", "Forsøk 1")}</div>
              <div className="text-2xl font-light text-slate-800">{q.data.stages.attempt_1}</div>
            </div>
            <div className="border border-slate-100 rounded p-3" data-testid="metric-dunning-attempt2">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.dunningStage2", "Forsøk 2")}</div>
              <div className="text-2xl font-light text-slate-800">{q.data.stages.attempt_2}</div>
            </div>
            <div className="border border-slate-100 rounded p-3" data-testid="metric-dunning-attempt3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.dunningStage3", "Forsøk 3")}</div>
              <div className="text-2xl font-light text-slate-800">{q.data.stages.attempt_3}</div>
            </div>
            <div className="border border-slate-100 rounded p-3" data-testid="metric-dunning-cancelled-7d">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.dunningCancelled7d", "Kansellert 7d")}</div>
              <div className="text-2xl font-light text-rose-700">{q.data.stages.hard_cancel_7d}</div>
            </div>
            <div className="border border-slate-100 rounded p-3" data-testid="metric-dunning-recovery-7d">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.dunningRecoveryRate7d", "Recovery 7d")}</div>
              <div className="text-2xl font-light text-emerald-700">{q.data.totals.recoveryRate7d}%</div>
              <div className="text-[10px] text-slate-400">{q.data.stages.recovered_7d} {t("abonnement.engine.dunningRecovered", "reddet")}</div>
            </div>
          </div>
          {q.data.rows.length === 0 ? (
            <StateNote testId="state-dunning-empty">
              {t("abonnement.engine.dunningEmpty", "Ingen abonnementer i dunning-flyt akkurat nå.")}
            </StateNote>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">{t("abonnement.engine.dunningColSub", "Abo-ID")}</th>
                  <th className="text-left">{t("abonnement.engine.dunningColStage", "Stage")}</th>
                  <th className="text-right">{t("abonnement.engine.dunningColAttempts", "Forsøk")}</th>
                  <th className="text-right">{t("abonnement.engine.dunningColNext", "Neste forsøk")}</th>
                  <th className="text-left pl-4">{t("abonnement.engine.dunningColReason", "Årsak")}</th>
                </tr>
              </thead>
              <tbody>
                {q.data.rows.map((r) => (
                  <tr key={r.subscriptionId} className="border-b border-slate-50" data-testid={`row-dunning-${r.subscriptionId}`}>
                    <td className="py-2 font-mono text-[11px] text-slate-600">{r.subscriptionId.slice(0, 8)}…</td>
                    <td>
                      <span className="inline-flex items-center text-[10px] px-2 py-0.5 border rounded-full bg-amber-50 border-amber-200 text-amber-800">
                        {stageLabel(r.currentStage)}
                      </span>
                    </td>
                    <td className="text-right">{r.attempts}</td>
                    <td className="text-right text-[12px] text-slate-600">{fmt(r.nextAttemptAt)}</td>
                    <td className="pl-4 text-[12px] text-slate-500 truncate max-w-[280px]">{r.lastFailureReason ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Card>
  );
}

function FornyelsesKontrollSeksjon() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const dryRunM = useDryRunRenewals();
  const forceRunM = useForceRunRenewals();
  const runsQ = useRenewalRuns(20);

  const [preview, setPreview] = useState<RenewalRunResult | null>(null);
  const [lastResult, setLastResult] = useState<RenewalRunResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const runDryRun = useCallback(async () => {
    try {
      const result = await dryRunM.mutateAsync({});
      setPreview(result);
      toast({
        title: t("abonnement.engine.dryRunComplete", "Dry-run fullført"),
        description: `${result.renewed} av ${result.considered} ville fornyes — ${formatNok(Math.round(result.totalAmountOre / 100))} kr totalt.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : t("common.unknownError", "Ukjent feil");
      toast({ title: t("abonnement.engine.dryRunFailed", "Dry-run feilet"), description: message, variant: "destructive" });
    }
  }, [dryRunM, toast, t]);

  const runForceRun = useCallback(async () => {
    setConfirmOpen(false);
    try {
      const result = await forceRunM.mutateAsync({});
      setLastResult(result);
      setPreview(null);
      if (result.errors > 0) {
        toast({
          title: t("abonnement.engine.renewalDoneWithErrors", "Fornying ferdig — med feil"),
          description: `${result.renewed} fornyet · ${result.errors} feil · ${result.skipped} hoppet over.`,
          variant: "destructive",
        });
      } else {
        toast({
          title: t("abonnement.engine.renewalDone", "Fornying ferdig"),
          description: `${result.renewed} fornyet · ${formatNok(Math.round(result.totalAmountOre / 100))} kr totalt.`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t("common.unknownError", "Ukjent feil");
      toast({ title: t("abonnement.engine.renewalFailed", "Fornying feilet"), description: message, variant: "destructive" });
    }
  }, [forceRunM, toast, t]);

  const last = runsQ.data?.last ?? null;
  const runs = runsQ.data?.runs ?? [];
  const isBusy = dryRunM.isPending || forceRunM.isPending;

  return (
    <>
      <Card
        title={t("abonnement.engine.renewalControl", "Fornyelses-kontroll")}
        subtitle={t("abonnement.engine.renewalControlSub", "Dry-run for å se hva som ville skje, force-run for å kjøre jobben manuelt")}
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={runDryRun}
              disabled={isBusy}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="button-renewal-dry-run"
            >
              {dryRunM.isPending ? t("abonnement.engine.dryRunRunning", "Kjører dry-run…") : t("abonnement.engine.dryRunBtn", "Dry-run (24 t)")}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={isBusy}
              className={`text-[12px] ${accent.bg} text-white rounded-md px-3 py-1.5 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed`}
              data-testid="button-renewal-force-run"
            >
              {forceRunM.isPending ? t("abonnement.engine.forceRunning", "Kjører…") : t("abonnement.engine.forceRunBtn", "Force-run nå")}
            </button>
          </div>
        }
      >
        {/* Siste-kjøring-kort + KPI-rad */}
        <div className="grid grid-cols-4 gap-3 mb-4">
          <div className="border border-slate-200 rounded-md p-3 bg-slate-50/60" data-testid="card-last-run">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.lastRealRun", "Siste ekte kjøring")}</div>
            <div className="text-[14px] font-semibold text-slate-800 mt-1" data-testid="text-last-run-time">
              {last ? formatDateTimeNo(last.startedAt) : "—"}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5" data-testid="text-last-run-source">
              {last ? triggerSourceLabel(last.triggerSource, t) : t("abonnement.engine.noRunsYet", "Ingen kjøring registrert ennå")}
            </div>
          </div>
          <div className="border border-slate-200 rounded-md p-3" data-testid="card-last-processed">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.processed", "Behandlet")}</div>
            <div className="text-[18px] font-semibold text-slate-800 mt-1 tabular-nums" data-testid="text-last-processed">
              {last ? last.processed : "—"}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">{t("abonnement.engine.processedSub", "vurderte abos")}</div>
          </div>
          <div className="border border-slate-200 rounded-md p-3" data-testid="card-last-succeeded">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.succeeded", "Vellykket")}</div>
            <div className="text-[18px] font-semibold text-emerald-700 mt-1 tabular-nums" data-testid="text-last-succeeded">
              {last ? last.succeeded : "—"}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {last ? `${formatNok(Math.round(last.totalAmountOre / 100))} kr` : "—"}
            </div>
          </div>
          <div className="border border-slate-200 rounded-md p-3" data-testid="card-last-failed">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">{t("abonnement.engine.failed", "Feilet")}</div>
            <div className={`text-[18px] font-semibold mt-1 tabular-nums ${last && last.failed > 0 ? "text-rose-600" : "text-slate-800"}`} data-testid="text-last-failed">
              {last ? last.failed : "—"}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {last ? `${last.skipped} ${t("abonnement.engine.skippedLabel", "hoppet over")}` : "—"}
            </div>
          </div>
        </div>

        {/* Resultat-badge for ferskeste kjøring (force-run-utfall) */}
        {lastResult && (
          <div className="mb-4 p-3 border border-emerald-200 bg-emerald-50 rounded-md text-[12px]" data-testid="badge-force-result">
            <div className="font-semibold text-emerald-800">{t("abonnement.engine.forceResultTitle", "Resultat fra siste force-run")}</div>
            <div className="text-emerald-700 mt-1">
              {lastResult.renewed} {t("abonnement.engine.succeeded", "vellykket")} · {lastResult.errors} {t("abonnement.engine.failed", "feilet")} · {lastResult.skipped} {t("abonnement.engine.skippedLabel", "hoppet over")} · {formatNok(Math.round(lastResult.totalAmountOre / 100))} kr
            </div>
          </div>
        )}

        {/* Dry-run-preview */}
        {preview && (
          <div className="mb-4 border border-blue-200 bg-blue-50/60 rounded-md p-3" data-testid="panel-dry-run-preview">
            <div className="flex items-center justify-between mb-2">
              <div>
                <div className="text-[12px] font-semibold text-blue-900">{t("abonnement.engine.dryRunPreviewTitle", "Dry-run-preview (neste 24 t)")}</div>
                <div className="text-[11px] text-blue-700 mt-0.5">
                  {preview.renewed} {t("abonnement.engine.previewWouldRenew", "ville fornyes")} · {preview.skipped} {t("abonnement.engine.previewSkipped", "hoppes over")} · {preview.errors} {t("abonnement.engine.previewError", "feil")} · {formatNok(Math.round(preview.totalAmountOre / 100))} kr
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="text-[11px] text-slate-500 hover:text-slate-700"
                data-testid="button-clear-preview"
              >
                {t("abonnement.engine.dryRunClose", "Lukk")}
              </button>
            </div>
            {preview.previews.length === 0 ? (
              <div className="text-[12px] text-slate-600 italic" data-testid="text-preview-empty">
                {t("abonnement.engine.dryRunEmpty", "Ingen abonnementer forfaller de neste 24 timene.")}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]" data-testid="table-preview">
                  <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-blue-200">
                    <tr>
                      <th className="text-left py-1.5">{t("abonnement.engine.previewCustomer", "Kunde")}</th>
                      <th className="text-left">{t("abonnement.engine.previewStatus", "Status")}</th>
                      <th className="text-left">{t("abonnement.engine.previewNextRenewal", "Neste fornying")}</th>
                      <th className="text-right">{t("abonnement.engine.previewAmount", "Beløp")}</th>
                      <th className="text-left pl-3">{t("abonnement.engine.previewNote", "Notat")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.previews.map((p) => (
                      <tr key={p.subscriptionId} className="border-b border-blue-100 last:border-0" data-testid={`row-preview-${p.subscriptionId}`}>
                        <td className="py-1.5 text-slate-700">{p.customerName || `Abo ${p.subscriptionId.slice(0, 6)}`}</td>
                        <td><PreviewBadge status={p.status} /></td>
                        <td className="text-slate-600">{formatDateTimeNo(p.nextBillingAt)}</td>
                        <td className="text-right tabular-nums text-slate-700">
                          {p.totalAmountOre > 0 ? `${formatNok(Math.round(p.totalAmountOre / 100))} kr` : "—"}
                        </td>
                        <td className="pl-3 text-[11px] text-slate-500">{p.reason ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Kjørings-historikk */}
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-2">{t("abonnement.engine.runHistoryTitle", "Kjørings-historikk · siste 20")}</div>
          {runsQ.isLoading && <StateNote testId="state-runs-loading">{t("abonnement.engine.runHistoryLoading", "Henter historikk…")}</StateNote>}
          {runsQ.isError && <StateNote testId="state-runs-error" tone="warn">Feil: {(runsQ.error as Error).message}</StateNote>}
          {runsQ.isSuccess && runs.length === 0 && (
            <StateNote testId="state-runs-empty">{t("abonnement.engine.runHistoryEmpty", "Ingen kjøringer registrert ennå.")}</StateNote>
          )}
          {runs.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]" data-testid="table-renewal-runs">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">{t("abonnement.engine.runColTime", "Tidspunkt")}</th>
                    <th className="text-left">{t("abonnement.engine.runColType", "Type")}</th>
                    <th className="text-left">{t("abonnement.engine.runColTarget", "Mål")}</th>
                    <th className="text-right">{t("abonnement.engine.processed", "Behandlet")}</th>
                    <th className="text-right">{t("abonnement.engine.succeeded", "Vellykket")}</th>
                    <th className="text-right">{t("abonnement.engine.failed", "Feilet")}</th>
                    <th className="text-right">{t("abonnement.engine.runColSkipped", "Hoppet over")}</th>
                    <th className="text-right pr-1">{t("abonnement.engine.runColAmount", "Beløp")}</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r: RenewalRunRow) => (
                    <tr key={r.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50" data-testid={`row-renewal-run-${r.id}`}>
                      <td className="py-2 text-slate-700" data-testid={`text-run-time-${r.id}`}>{formatDateTimeNo(r.startedAt)}</td>
                      <td>
                        {r.dryRun ? (
                          <span className="inline-flex items-center text-[10px] px-2 py-0.5 border rounded-full bg-blue-50 text-blue-700 border-blue-200" data-testid={`badge-run-dry-${r.id}`}>{t("abonnement.engine.runTypeDry", "Dry-run")}</span>
                        ) : (
                          <span className="inline-flex items-center text-[10px] px-2 py-0.5 border rounded-full bg-emerald-50 text-emerald-700 border-emerald-200" data-testid={`badge-run-real-${r.id}`}>{t("abonnement.engine.runTypeReal", "Ekte")}</span>
                        )}
                      </td>
                      <td className="text-[11px] text-slate-500">{triggerSourceLabel(r.triggerSource, t)}{r.subscriptionId ? <span className="ml-1 text-slate-400">· {r.subscriptionId.slice(0, 6)}…</span> : null}</td>
                      <td className="text-right tabular-nums text-slate-700">{r.processed}</td>
                      <td className="text-right tabular-nums text-emerald-700 font-medium">{r.succeeded}</td>
                      <td className={`text-right tabular-nums font-medium ${r.failed > 0 ? "text-rose-600" : "text-slate-400"}`}>{r.failed}</td>
                      <td className="text-right tabular-nums text-slate-500">{r.skipped}</td>
                      <td className="text-right tabular-nums text-slate-700 pr-1">
                        {r.totalAmountOre > 0 ? `${formatNok(Math.round(r.totalAmountOre / 100))} kr` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent data-testid="dialog-confirm-force-run">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("abonnement.engine.confirmForceTitle", "Kjøre fornyelses-jobben nå?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("abonnement.engine.confirmForceDescription", "Dette starter den ekte fornyelses-jobben mot alle abonnementer som forfaller. Det opprettes nye fornyings-ordre, sendes til betalings-adapteret og resultatet logges. Bruk dry-run først hvis du er usikker.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-renewal-confirm-cancel">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={runForceRun}
              className={`${accent.bg} text-white hover:opacity-90`}
              data-testid="button-renewal-confirm-ok"
            >
              {t("abonnement.engine.confirmForceOk", "Ja, kjør fornying")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default function AbonnementsMotoren() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [isExporting, setIsExporting] = useState(false);
  // Atomic in-flight-lås — `isExporting` (state) er asynkron mellom render og
  // commit, så et ekstra ref-flagg garanterer at to raske klikk ikke starter
  // dobbel eksport selv om disabled-attributtet ikke har rukket å oppdatere.
  const exportInFlightRef = useRef(false);
  const subStatsQ = useSubscriptionStats();
  const customerStatsQ = useCustomerStats();
  const revenueQ = useMonthlyRevenue(12);
  const atRiskQ = useAtRiskSubscriptions(10);

  // Eksporterer hele abonnement-listen (alle statuser, alle planer) som CSV.
  // Listen i `AlleAbonnementerSeksjon` har sine egne klient-side-filtre, men
  // header-knappen er ment som "full eksport" på tvers — det er det brukeren
  // typisk vil ha til regnskap/analyse.
  const handleExport = useCallback(() => {
    if (exportInFlightRef.current) return;
    exportInFlightRef.current = true;
    setIsExporting(true);
    try {
      // Task #1868 — server streamer hele resultatet via redirect-download.
      // Toast-en bekrefter at nedlastingen er igangsatt; selve antall rader
      // ser brukeren i den nedlastede fila.
      exportSubscriptionsCsv({});
      toast({
        title: t("abonnement.engine.toastExportDone", "Eksport startet"),
        description: t("abonnement.engine.toastExportStreaming", "Nedlastingen starter i nettleseren."),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : t("abonnement.engine.unknownError", "Ukjent feil");
      toast({ title: t("abonnement.engine.exportError", "Eksport feilet"), description: message, variant: "destructive" });
    } finally {
      // Frigjør låsen raskt — selve filnedlastingen kjører videre i bakgrunnen.
      setTimeout(() => {
        exportInFlightRef.current = false;
        setIsExporting(false);
      }, 500);
    }
  }, [toast, t]);

  const churnRows = useMemo(() => (atRiskQ.data || []).map((s) => subToChurn(s, t)), [atRiskQ.data, t]);

  const resolveChurn = useCallback((id: string): ChurnRisikoRecord | null => {
    return churnRows.find((r) => r.id === id) ?? null;
  }, [churnRows]);
  const [valgtChurn, setValgtChurn] = useOverlayParam<ChurnRisikoRecord>("churn", resolveChurn);

  // Task #385 — `?abo=<id>` åpner detalj-drawer for et abonnement.
  // Resolveren returnerer bare id-en + et eventuelt customerName-hint
  // (drawer-komponenten henter selv full detalj fra serveren).
  type AboHandle = { id: string; customerName?: string };
  const resolveAbo = useCallback((id: string): AboHandle | null => {
    return id ? { id } : null;
  }, []);
  const [valgtAbo, setValgtAbo] = useOverlayParam<AboHandle>("abo", resolveAbo);
  const onOpenAbo = useCallback((id: string, customerName: string) => {
    setValgtAbo({ id, customerName }, id);
  }, [setValgtAbo]);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  // Task #1869 — Globale tastatur-snarveier på siden:
  //   `/`  → fokuser søke-feltet i abo-listen
  //   `?`  → vis liten hjelpe-toast med shortcut-oversikt
  //   `g`+`a` → scroll til "Alle abonnementer"-seksjonen
  // Vi unngår å trigge når brukeren skriver i input/textarea/contenteditable
  // for å ikke kapre vanlig skrivebehandling.
  useEffect(() => {
    let lastG = 0;
    function isTypingTarget(el: EventTarget | null): boolean {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (el.isContentEditable) return true;
      return false;
    }
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (e.key === "/") {
        const el = document.querySelector<HTMLInputElement>('[data-testid="input-subscription-search"]');
        if (el) { e.preventDefault(); el.focus(); el.select(); }
      } else if (e.key === "?") {
        e.preventDefault();
        toast({
          title: t("abonnement.engine.shortcutsTitle", "Hurtigtaster"),
          description: t("abonnement.engine.shortcutsDesc", "/ fokuser søk · g+a hopp til abo-listen · Enter åpne valgt rad · Esc lukk drawer"),
        });
      } else if (e.key.toLowerCase() === "g") {
        lastG = Date.now();
      } else if (e.key.toLowerCase() === "a" && Date.now() - lastG < 1200) {
        const el = document.querySelector('[data-testid="table-internal-subscriptions"]');
        if (el) { e.preventDefault(); el.scrollIntoView({ behavior: "smooth", block: "start" }); }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toast, t]);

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
      pageCrumbs={[t("abonnement.engine.crumbShop", "Nettbutikk"), t("abonnement.engine.crumbSubs", "Abonnementer"), t("abonnement.engine.crumbCustomers", "Kunder")]}
      pageTitle={t("abonnement.engine.pageTitle", "Abonnements-motoren")}
      pageSubtitle={t("abonnement.engine.pageSubtitle", "MRR, fornying og at-risk — sanntid fra abonnement-tabellen")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button
            type="button"
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed"
            data-testid="btn-export"
            disabled={isExporting}
            onClick={handleExport}
          >
            {isExporting ? t("abonnement.engine.exporting", "Eksporterer…") : t("abonnement.engine.exportBtn", "↧ Eksporter")}
          </button>
          <button
            type="button"
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-new-plan"
            onClick={() => setLocation("/admin/nettbutikk/abo-planer?nyplan=1")}
          >
            {t("abonnement.engine.newPlanBtn", "+ Ny abo-plan")}
          </button>
        </>
      }
    >
      <HubTabs activeId="abo" tabs={ABO_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{t("abonnement.engine.statusHeading", "Abonnement-status")}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-page-subtitle">
          {subs
            ? `${subs.active} ${t("abonnement.engine.kpiActive", "aktive")} · ${subs.paused} ${t("abonnement.engine.kpiPaused", "pauset")} · ${subs.onHold} ${t("abonnement.engine.kpiOnHold", "fakturahold")} · ${subs.churned30d} churn (30 d)`
            : t("abonnement.engine.fetchingStats", "Henter abonnement-statistikk…")}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="MRR"
          value={subs ? `${formatNok(mrrK)}k` : "—"}
          sub={t("abonnement.engine.kpiMrrSub", "NOK månedlig (aktive)")}
          delta={subs ? `${subs.active} abo` : t("abonnement.engine.kpiFetching", "henter…")}
          deltaTone={subs && subs.mrrOre > 0 ? "up" : "flat"}
          icon="$"
          onClick={goto("rapport")}
          testId="kpi-mrr"
        />
        <KpiCard
          accent={accent}
          label="ARR"
          value={subs ? `${formatNok(arrK)}k` : "—"}
          sub={t("abonnement.engine.kpiArrSub", "NOK årlig (MRR × 12)")}
          delta={subs && subs.expectedNext30DaysOre > 0 ? `${formatNok(expectedK)}k ${t("abonnement.engine.kpiNext30d", "neste 30 d")}` : t("abonnement.engine.kpiNoExpected", "ingen forventede")}
          deltaTone="up"
          icon="∑"
          onClick={goto("rapport")}
          testId="kpi-arr"
        />
        <KpiCard
          accent={accent}
          label={t("abonnement.engine.kpiActiveSubs", "AKTIVE ABO")}
          value={subs ? String(subs.active) : "—"}
          sub={subs ? `${subs.cancelAtPeriodEnd} ${t("abonnement.engine.kpiCancelledAtPeriod", "oppsagt v/period-slutt")}` : "—"}
          delta={subs && subs.avgRecurringAmount > 0 ? `${t("abonnement.engine.kpiAvg", "Snitt")} ${formatNok(Math.round(subs.avgRecurringAmount / 100))} kr` : t("abonnement.engine.kpiFetching", "henter…")}
          deltaTone="up"
          icon="◉"
          onClick={goto("kunder")}
          testId="kpi-aktive-abo"
        />
        <KpiCard
          accent={accent}
          label={t("abonnement.engine.kpiChurn30d", "CHURN 30 D")}
          value={subs ? String(subs.churned30d) : "—"}
          sub={subs ? `${subs.churnRate30d}% ${t("abonnement.engine.kpiRate", "rate")}` : "—"}
          delta={subs ? `${subs.onHold} ${t("abonnement.engine.kpiOnHold", "fakturahold")}` : t("abonnement.engine.kpiFetching", "henter…")}
          deltaTone={subs && subs.churned30d > 0 ? "down" : "flat"}
          icon="↘"
          onClick={goto("kunder")}
          testId="kpi-churn"
        />
      </div>

      <AiInsightRow
        items={[
          { tone: subs && subs.mrrOre > 0 ? "mulighet" : "advarsel", label: "MRR",
            text: subs ? `${formatNok(Math.round(subs.mrrOre / 100))} kr ${t("abonnement.engine.insightActiveMrr", "aktiv MRR")}` : t("abonnement.engine.insightFetchingMrr", "Henter MRR…"),
            sub: !subs
              ? t("abonnement.engine.fetchingStats", "Henter abonnement-statistikk…")
              : subs.mrrOre === 0
                ? t("abonnement.engine.insightNoActive", "Ingen aktive abonnementer. Lansér første abo-plan for å starte gjenkjøp.")
                : t("abonnement.engine.insightExpectedNext30", "Forventet {{amount}} kr i fornying neste 30 dager.", { amount: formatNok(Math.round(subs.expectedNext30DaysOre / 100)) }),
            onClick: goto("rapport"), testId: "ai-insight-mrr" },
          { tone: subs && subs.renewalsLast30Days > 0 ? "mulighet" : "advarsel", label: t("abonnement.engine.insightRenewalLabel", "FORNYING"),
            text: subs ? t("abonnement.engine.insightRenewalText", "{{count}} fornyings-ordre siste 30 d", { count: subs.renewalsLast30Days }) : t("abonnement.engine.kpiFetching", "Henter…"),
            sub: subs && subs.renewalsLast30Days > 0
              ? t("abonnement.engine.insightRenewalRate", "{{rate}}% suksess-rate på fornyings-betalinger.", { rate: subs.renewalSuccessRate })
              : t("abonnement.engine.insightNoRenewals", "Ingen fornyings-ordre ennå. Følg opp første abo-syklus."),
            onClick: goto("rapport"), testId: "ai-insight-fornying" },
          { tone: subs && subs.onHold > 0 ? "advarsel" : (subs && subs.cancelAtPeriodEnd > 0 ? "advarsel" : "mulighet"), label: t("abonnement.engine.insightRiskLabel", "RISIKO"),
            text: subs ? t("abonnement.engine.insightRiskText", "{{count}} risiko-abo", { count: subs.onHold + subs.cancelAtPeriodEnd + subs.paused }) : t("abonnement.engine.kpiFetching", "Henter…"),
            sub: subs && subs.onHold > 0
              ? t("abonnement.engine.insightRiskFailed", "{{count}} kunder har mislykket betaling — krever manuell oppfølging.", { count: subs.onHold })
              : t("abonnement.engine.insightRiskWatch", "Hold øye med fakturahold og oppsigelser."),
            onClick: goto("kunder"), testId: "ai-insight-risiko" },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title={t("abonnement.engine.revenueTitle", "Omsetning siste 12 mnd")} subtitle={t("abonnement.engine.revenueSub", "kNOK · alle ordre (inkl. abo-fornying)")} className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />{t("abonnement.engine.revenueCurrent", "Inneværende")}</span><span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-300 rounded-full" />{t("abonnement.engine.revenuePrev", "Forrige")}</span></div>}
        >
          {revenueQ.isLoading && <StateNote testId="state-rev-loading">{t("abonnement.engine.fetchingRevenue", "Henter omsetning…")}</StateNote>}
          {revenueQ.isError && <StateNote testId="state-rev-error" tone="warn">Feil: {(revenueQ.error as Error).message}</StateNote>}
          {revenue && (
            <LineChart series={revenue.current.map((v) => Math.round(v / 1000))} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 3))} />
          )}
        </Card>
        <Card title={t("abonnement.engine.statusDistTitle", "Status-fordeling")} subtitle={subs ? `${subs.total} ${t("abonnement.engine.statusDistSub", "abonnementer totalt")}` : "—"}>
          {subStatsQ.isLoading && <StateNote testId="state-substats-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
          {subStatsQ.isError && <StateNote testId="state-substats-error" tone="warn">Feil: {(subStatsQ.error as Error).message}</StateNote>}
          {subs && (
            <>
              <div className="flex justify-center">
                <Donut
                  value={subs.total > 0 ? Math.round((subs.active / subs.total) * 100) : 0}
                  label={`${subs.total > 0 ? Math.round((subs.active / subs.total) * 100) : 0}%`}
                  sub={t("abonnement.engine.kpiActiveSubs", "AKTIVE ABO")}
                  color={accent.hex}
                />
              </div>
              <ul className="text-[12px] mt-3 space-y-1.5" data-testid="list-status-fordeling">
                {[
                  { c: "bg-emerald-700", l: t("abonnement.engine.kpiActive", "Aktive"), v: subs.active, key: "aktive" },
                  { c: "bg-amber-500", l: t("abonnement.engine.kpiPaused", "Pauset"), v: subs.paused, key: "pauset" },
                  { c: "bg-rose-500", l: t("abonnement.engine.kpiOnHold", "Fakturahold"), v: subs.onHold, key: "on-hold" },
                  { c: "bg-slate-400", l: t("abonnement.engine.kpiCancelled", "Kansellert"), v: subs.cancelled, key: "kansellert" },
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
        <Card title={t("abonnement.engine.revTrendTitle", "Omsetnings-trend")} subtitle={t("abonnement.engine.revTrendSub", "Siste 12 mnd (kNOK)")} className="col-span-1">
          {revenue && <Bars data={revenue.current.map((v) => Math.round(v / 1000))} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 1))} highlight={revenue.current.length - 1} height={140} />}
          {revenue && <div className="text-[11px] text-slate-500 text-center mt-2">{t("abonnement.engine.lastMonth", "Siste mnd")}: <span className="font-semibold text-slate-800" data-testid="text-last-month-revenue">{Math.round(revenue.current[revenue.current.length - 1] / 1000)}k</span></div>}
        </Card>
        <Card title={t("abonnement.engine.orderGrowthTitle", "Ordre-tilvekst")} subtitle={t("abonnement.engine.orderGrowthSub", "Siste 12 mnd")} className="col-span-1">
          {revenue && <Bars data={revenue.currentOrders} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 1))} highlight={revenue.currentOrders.length - 1} height={140} />}
          {revenue && <div className="text-[11px] text-slate-500 text-center mt-2">{t("abonnement.engine.lastMonth", "Siste mnd")}: <span className="font-semibold text-slate-800" data-testid="text-last-month-orders">{revenue.currentOrders[revenue.currentOrders.length - 1]}</span> {t("abonnement.engine.ordersUnit", "ordre")}</div>}
        </Card>
        <Card title={t("abonnement.engine.pipelineTitle", "Pipeline-helse")} subtitle={t("abonnement.engine.pipelineSub", "Abonnement-motor sanntid")}>
          {subStatsQ.isLoading && <StateNote testId="state-pipeline-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
          {subs && (
            <>
              <ul className="space-y-2 text-[12px] text-slate-600" data-testid="list-pipeline-status">
                <li className="flex items-center justify-between">
                  <span>{t("abonnement.engine.pipelineExpected30", "Forventet inn (30 d)")}</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-expected-30d">{formatNok(Math.round(subs.expectedNext30DaysOre / 100))} kr</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>{t("abonnement.engine.pipelineRenewals30", "Fornyings-ordre (30 d)")}</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-renewals-30d">{subs.renewalsLast30Days}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>{t("abonnement.engine.pipelineSuccessRate", "Suksess-rate fornying")}</span>
                  <span className={`font-semibold tabular-nums ${subs.renewalSuccessRate >= 90 ? "text-emerald-600" : subs.renewalSuccessRate >= 70 ? "text-amber-600" : "text-rose-600"}`} data-testid="text-renewal-success">{subs.renewalSuccessRate}%</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>{t("abonnement.engine.pipelineAvgRenewals", "Snitt fornyinger / abo")}</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-renewals">{subs.avgRenewals}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>{t("abonnement.engine.pipelineAvgDuration", "Snitt levetid (dager)")}</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-duration">{subs.avgDurationDays}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>{t("abonnement.engine.pipelineAvgClv", "Snitt CLV (abo-kunder)")}</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-clv">{formatNok(Math.round(subs.avgClv / 100))} kr</span>
                </li>
              </ul>
              <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                {subs.active === 0
                  ? t("abonnement.engine.pipelineNoActive", "Ingen aktive abonnementer ennå. Tall fylles inn etter første abo-ordre.")
                  : t("abonnement.engine.pipelineChampions", "{{champions}} champions og {{loyal}} loyal-kunder klare for abo-utrulling.", { champions, loyal })}
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Task #1869 — MRR-bevegelse (stacked) + Frivillig vs ufrivillig churn */}
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2"><MrrMovementCard /></div>
        <div className="col-span-1"><ChurnSplitCard /></div>
      </div>

      {/* Task #1869 — Kohort-retensjon + CLV-trend */}
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2"><CohortRetentionCard /></div>
        <div className="col-span-1"><ClvTrendCard /></div>
      </div>

      <AlleAbonnementerSeksjon onOpenAbo={onOpenAbo} />

      <FornyelsesKontrollSeksjon />

      <DunningPipelineSeksjon />

      <Card title={t("abonnement.engine.atRiskTitle", "At-risk-abonnementer — prioritert oppfølging")}
        subtitle={atRiskQ.isSuccess ? `${churnRows.length} ${t("abonnement.engine.atRiskSub", "abo som krever handling")}` : t("abonnement.engine.kpiFetching", "Henter…")}
        action={<button className={`text-[11px] ${accent.text}`} onClick={goto("kunder")} data-testid="link-all-customers">{t("abonnement.engine.seeAllCustomers", "Se alle kunder →")}</button>}
      >
        {atRiskQ.isLoading && <StateNote testId="state-churn-loading">{t("abonnement.engine.kpiFetching", "Henter…")}</StateNote>}
        {atRiskQ.isError && <StateNote testId="state-churn-error" tone="warn">Feil: {(atRiskQ.error as Error).message}</StateNote>}
        {atRiskQ.isSuccess && churnRows.length === 0 && (
          <StateNote testId="state-churn-empty">
            {t("abonnement.engine.atRiskEmpty", "Ingen abonnementer i risiko-sone. Alt løper som det skal.")}
          </StateNote>
        )}
        {churnRows.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">{t("abonnement.engine.tableCustomer", "Kunde")}</th>
                <th className="text-left">{t("abonnement.engine.tableStatus", "Status")}</th>
                <th className="text-right">{t("abonnement.engine.atRiskLastEvent", "Sist hendelse")}</th>
                <th className="text-right">{t("abonnement.engine.atRiskScore", "Risiko-score")}</th>
                <th className="text-right">{t("abonnement.engine.atRiskReason", "Hovedårsak")}</th>
                <th className="text-right">{t("abonnement.engine.atRiskTrend", "Trend")}</th>
                <th className="text-right">{t("abonnement.engine.atRiskAction", "Anbefalt grep")}</th>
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
                    aria-label={`${t("abonnement.engine.openRiskDetails", "Åpne risiko-detaljer for")} ${r.navn}`}
                    data-testid={`row-churn-${r.id}`}
                  >
                    <td className="py-2.5">
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{r.initialer}</div>
                        <span className="font-medium text-slate-800">{r.navn}</span>
                      </div>
                    </td>
                    <td className="text-slate-500" data-testid={`text-status-${r.id}`}>{statusLabel(s.status, t)}</td>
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
    {valgtAbo && (
      <AbonnementDetaljDrawer
        id={valgtAbo.id}
        customerName={valgtAbo.customerName}
        onClose={() => setValgtAbo(null)}
      />
    )}
    </>
  );
}
