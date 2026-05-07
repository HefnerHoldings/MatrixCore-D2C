import { useEffect, useId, useRef, useState } from "react";
import { ACCENTS } from "./_shell";
import { useNerveNavSelect, useNerveHubSelect } from "./_shell";
import {
  formatNok,
  formatOreAsKr,
  useAdCampaigns,
  useAdminNotificationsUnreadCount,
  useAiVisibility,
  useAutopilotDashboard,
  useConversionRate,
  useDailySnapshot,
  useOrderStats,
  useRepurchaseRate,
  useAiPulseToday,
  useAiPulseHistory,
  useSkipAiPulse,
  useActAiPulse,
  type AiPulseSeverity,
  type AiPulseHistoryStatusFilter,
  type AiPulseInsightRow,
} from "@/hooks/useAdminApi";
import type { HubKey } from "./_shell";

import { useTranslation } from "react-i18next";
const GOLD = "#D4AF37";

type Severity = "ok" | "info" | "warn" | "alert" | "neutral";

const SEV_STYLES: Record<Severity, { wrap: string; icon: string; label: string }> = {
  ok:      { wrap: "border-emerald-300 bg-emerald-50 hover:bg-emerald-100", icon: "text-emerald-600", label: "text-emerald-900" },
  info:    { wrap: "border-slate-200 bg-white hover:bg-slate-50",           icon: "text-slate-500",   label: "text-slate-800" },
  warn:    { wrap: "border-amber-300 bg-amber-50 hover:bg-amber-100",       icon: "text-amber-700",   label: "text-amber-900" },
  alert:   { wrap: "border-rose-300 bg-rose-50 hover:bg-rose-100",          icon: "text-rose-700",    label: "text-rose-900" },
  neutral: { wrap: "border-slate-200 bg-white hover:bg-slate-50",           icon: "text-slate-400",   label: "text-slate-700" },
};

function PulseLineGraph({
  values,
  priorValues,
  targetPerDay,
  targetLabel,
}: {
  values: number[];
  priorValues: number[] | null;
  targetPerDay: number | null;
  targetLabel: string;
}) {
  if (values.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-[12px] text-slate-400">
        {t("_PulseToppen:ingenDagligeTallEnnaa")}
      </div>
    );
  }
  const w = 760;
  const h = 200;
  const pad = 24;
  const priorAlignedRaw = priorValues && priorValues.length > 0 ? priorValues : null;
  const priorAligned = priorAlignedRaw
    ? priorAlignedRaw.length === values.length
      ? priorAlignedRaw
      : priorAlignedRaw.length > values.length
      ? priorAlignedRaw.slice(priorAlignedRaw.length - values.length)
      : [...Array(values.length - priorAlignedRaw.length).fill(0), ...priorAlignedRaw]
    : null;
  const priorMax = priorAligned ? Math.max(...priorAligned, 0) : 0;
  const maxRaw = Math.max(...values, priorMax, targetPerDay ?? 0, 1);
  const maxY = maxRaw * 1.15;
  const xStep = values.length > 1 ? (w - pad * 2) / (values.length - 1) : 0;
  const toY = (v: number) => h - pad - (v / maxY) * (h - pad * 2);
  const buildPath = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? "M" : "L"} ${pad + i * xStep} ${toY(v)}`).join(" ");
  const path = buildPath(values);
  const priorPath = priorAligned ? buildPath(priorAligned) : null;
  const priorAreaPath = priorPath
    ? `${priorPath} L ${pad + (priorAligned!.length - 1) * xStep} ${h - pad} L ${pad} ${h - pad} Z`
    : null;

  const targetY = targetPerDay != null ? toY(targetPerDay) : null;
  const last = values[values.length - 1];
  const lastX = pad + (values.length - 1) * xStep;
  const lastY = toY(last);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full" data-testid="pulse-line-graph">
      {[0, 1, 2, 3, 4].map((i) => (
        <line
          key={i}
          x1={pad}
          x2={w - pad}
          y1={pad + ((h - pad * 2) / 4) * i}
          y2={pad + ((h - pad * 2) / 4) * i}
          stroke="#e7e5e4"
          strokeWidth={1}
        />
      ))}
      {priorAreaPath && (
        <path d={priorAreaPath} fill={GOLD} fillOpacity={0.08} data-testid="pulse-prior-area" />
      )}
      {priorPath && (
        <path
          d={priorPath}
          fill="none"
          stroke={GOLD}
          strokeOpacity={0.45}
          strokeWidth={1.5}
          strokeDasharray="4 3"
          data-testid="pulse-prior-line"
        />
      )}
      {targetY !== null && (
        <>
          <line
            x1={pad}
            x2={w - pad}
            y1={targetY}
            y2={targetY}
            stroke="#16a34a"
            strokeWidth={1.5}
            strokeDasharray="2 4"
          />
          <text x={w - pad - 6} y={targetY - 4} fontSize="10" fill="#16a34a" textAnchor="end" fontWeight={600}>
            {targetLabel}
          </text>
        </>
      )}
      <path d={path} fill="none" stroke="#1c1917" strokeWidth={2.5} />
      <circle cx={lastX} cy={lastY} r={5} fill="#1c1917" />
      <circle cx={lastX} cy={lastY} r={9} fill="#1c1917" fillOpacity={0.15} />
      <g transform={`translate(${pad}, ${h - 6})`}>
        <line x1={0} x2={14} y1={-2} y2={-2} stroke="#1c1917" strokeWidth={2.5} />
        <text x={18} y={1} fontSize="10" fill="#57534e">Faktisk per dag</text>
        {priorPath && (
          <>
            <line
              x1={110}
              x2={124}
              y1={-2}
              y2={-2}
              stroke={GOLD}
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
            <text x={128} y={1} fontSize="10" fill="#57534e">I fjor</text>
          </>
        )}
      </g>
    </svg>
  );
}

// Task #613 — Trend-pil mot forrige sammenlignbare periode.
// Brukes i MiniKPI for å vise relativ %-endring vs forrige vindu med
// samme grønn/rød fargekode som yoy-badgen i Salgs-pulsen.
// `null` → ingen visning (UI faller tilbake til "naken" verdi).
//
// Task #892 — Hover/fokus/tap viser de underliggende tallene fra forrige
// periode (sesjoner/ordre, kunder etc) slik at brukeren kan vurdere om
// %-endringen er reell eller skyldes lavt datagrunnlag.
//   • Desktop: mus inn = åpne, mus ut = lukk, klikk = toggle
//   • Tastatur: Tab fokuserer pillen, Enter/Space toggler, Escape lukker
//   • Mobil: tap åpner, tap utenfor lukker (pointerdown-listener)
// Skjermlesere får alltid teksten via en sr-only beskrivelse koblet med
// `aria-describedby`, uavhengig av om popoveren er åpen eller ikke.
//
// Task #891 — `invertColors` snur fargekoden uten å endre pil-retningen.
// Brukes på Kanselleringer i Pulse-toppen: pilen viser fortsatt om tallet
// går opp eller ned, men fargen reflekterer at færre kanselleringer er
// positivt (↓ grønn, ↑ rød).
function DeltaArrow({
  deltaPct,
  previousLabel,
  testId,
  invertColors = false,
}: {
  deltaPct: number | null;
  previousLabel: string | null;
  testId: string;
  invertColors?: boolean;
}) {
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const tooltipId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointer = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (deltaPct == null) return null;
  const isUp = deltaPct >= 0;
  const isPositive = invertColors ? !isUp : isUp;
  const hasPrevious = previousLabel != null;

  return (
    <span ref={wrapperRef} className="relative inline-flex">
      <span
        data-testid={testId}
        role="button"
        tabIndex={0}
        aria-describedby={hasPrevious ? tooltipId : undefined}
        aria-expanded={hasPrevious ? open : undefined}
        title={hasPrevious ? undefined : `${isUp ? "+" : ""}${deltaPct} % vs forrige periode`}
        onPointerEnter={(e) => {
          // På touch fyrer pointerEnter rett før click; lar click-toggle
          // styre tilstanden i stedet, ellers ville pillen åpne+lukke seg.
          if (e.pointerType !== "touch") setOpen(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== "touch") setOpen(false);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          // MiniKPI-wrapperen er klikkbar (drill); pillen skal kun
          // toggle popoveren — ikke navigere.
          e.stopPropagation();
          if (hasPrevious) setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            if (hasPrevious) setOpen((v) => !v);
          }
        }}
        className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 uppercase tracking-wider font-medium tabular-nums rounded-sm cursor-help focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
          isPositive
            ? "bg-emerald-100 text-emerald-800"
            : "bg-rose-100 text-rose-800"
        }`}
      >
        <span aria-hidden>{isUp ? "↑" : "↓"}</span>
        {isUp ? "+" : ""}{deltaPct} %
      </span>
      {hasPrevious && (
        <>
          {/* Alltid i DOM så aria-describedby alltid har et gyldig mål for
              skjermlesere — også når den visuelle popoveren er lukket. */}
          <span id={tooltipId} className="sr-only">
            {previousLabel}
          </span>
          {open && (
            <span
              role="tooltip"
              aria-hidden="true"
              data-testid={`${testId}-tooltip`}
              className="absolute z-50 left-1/2 -translate-x-1/2 top-full mt-1 whitespace-nowrap rounded-md bg-slate-900 text-white text-[11px] px-2.5 py-1.5 shadow-lg pointer-events-none"
            >
              {previousLabel}
            </span>
          )}
        </>
      )}
    </span>
  );
}

function MiniKPI({
  label, value, sub, drillTo, onClick, testId, deltaPct, previousLabel, invertDeltaColors,
}: {
  label: string;
  value: string;
  sub: string;
  drillTo: string;
  onClick?: () => void;
  testId: string;
  // Når satt → vis trend-pil ved siden av verdien. null betyr "ingen
  // sammenligningsgrunnlag" (samme håndtering som yoy-badgen for omsetning).
  deltaPct?: number | null;
  // Task #892 — Tekst som vises i tooltipen på trend-pilen, f.eks.
  // "Forrige 30d: 12 ordre / 540 sesjoner = 2.22 %". null skjuler tooltipen
  // (faller tilbake til "naken" pil med kun %-endringen i title).
  previousLabel?: string | null;
  // Task #891 — for KPI-er der "ned" er bra (eks. Kanselleringer).
  invertDeltaColors?: boolean;
}) {
  // Task #892 — wrapperen er en <div role="button"> i stedet for <button>
  // slik at trend-pilen kan være sin egen fokuserbare popover-trigger uten
  // å nestes i et <button> (ugyldig HTML).
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
          e.preventDefault();
          onClick?.();
        }
      }}
      data-testid={testId}
      className="group block w-full text-left bg-white px-4 py-3 hover:bg-slate-50 transition-colors border-b border-slate-100 last:border-b-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 cursor-pointer"
    >
      <div className="flex items-start justify-between mb-1">
        <span className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">{label}</span>
        <span className="text-[12px] text-slate-300 group-hover:text-slate-600 transition-colors">›</span>
      </div>
      <div className="flex items-baseline gap-2">
        <div className="text-xl font-semibold text-slate-900 leading-none tabular-nums">{value}</div>
        <DeltaArrow
          deltaPct={deltaPct ?? null}
          previousLabel={previousLabel ?? null}
          testId={`${testId}-delta`}
          invertColors={invertDeltaColors}
        />
      </div>
      <div className="text-[11px] mt-1 text-slate-500">
        {sub}
        <span className="text-slate-400 ml-1">→ {drillTo}</span>
      </div>
    </div>
  );
}

function DriftChip({
  label, count, severity, drillTo, icon, onClick, testId,
}: {
  label: string;
  count: string;
  severity: Severity;
  drillTo: string;
  icon: string;
  onClick?: () => void;
  testId: string;
}) {
  const s = SEV_STYLES[severity];
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={`flex items-center gap-2.5 px-3 py-2.5 border ${s.wrap} transition-colors group w-full text-left rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400`}
    >
      <span className={`text-base ${s.icon} font-mono`} aria-hidden>{icon}</span>
      <div className="flex-1 min-w-0">
        <div className={`text-[13px] font-medium leading-tight ${s.label}`}>{count}</div>
        <div className="text-[11px] opacity-70 leading-tight mt-0.5 truncate">{label} → {drillTo}</div>
      </div>
      <span className="text-slate-300 group-hover:text-slate-700 flex-shrink-0">›</span>
    </button>
  );
}

// Task #933 — Popover på YoY-badgen i Salgs-pulsen viser fjorårs-omsetning
// + antall sammenlignede dagsbøtter, så brukeren raskt kan vurdere om
// %-endringen er reell. Gjenbruker samme interaksjonsmønster som
// DeltaArrow: hover/fokus/tap åpner, klikk utenfor + Escape lukker, og
// teksten ligger alltid i DOM via aria-describedby for skjermlesere.
function YoyBadge({
  deltaPct,
  priorRevenue,
  priorBucketCount,
}: {
  deltaPct: number;
  priorRevenue: number;
  priorBucketCount: number;
}) {
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const tooltipId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointer = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const isUp = deltaPct >= 0;
  const previousLabel = `I fjor (samme 30d-vindu): kr ${formatOreAsKr(priorRevenue)} over ${priorBucketCount} ${priorBucketCount === 1 ? "dag" : "dager"}`;

  return (
    <span ref={wrapperRef} className="relative inline-flex">
      <span
        data-testid="pulse-yoy-badge"
        role="button"
        tabIndex={0}
        aria-describedby={tooltipId}
        aria-expanded={open}
        onPointerEnter={(e) => {
          if (e.pointerType !== "touch") setOpen(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== "touch") setOpen(false);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            setOpen((v) => !v);
          }
        }}
        className={`text-[10px] px-1.5 py-0.5 uppercase tracking-wider font-medium cursor-help focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded-sm ${
          isUp ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
        }`}
      >
        {isUp ? "+" : ""}{deltaPct} % vs i fjor
      </span>
      <span id={tooltipId} className="sr-only">
        {previousLabel}
      </span>
      {open && (
        <span
          role="tooltip"
          aria-hidden="true"
          data-testid="pulse-yoy-badge-tooltip"
          className="absolute z-50 left-1/2 -translate-x-1/2 top-full mt-1 whitespace-nowrap rounded-md bg-slate-900 text-white text-[11px] px-2.5 py-1.5 shadow-lg pointer-events-none"
        >
          {previousLabel}
        </span>
      )}
    </span>
  );
}

export default function PulseToppen() {
  const onNavSelect = useNerveNavSelect();
  const onHubSelect = useNerveHubSelect();
  const goNav = (id: string, hub: HubKey) => () => onNavSelect?.(id, hub);
  const goHub = (hub: HubKey) => () => onHubSelect?.(hub);

  const orderStats30 = useOrderStats(30);
  const dailySnap = useDailySnapshot(30);
  // Task #608 — Pulse-toppen: ekte konvertering (GA4 sessions vs ordre)
  // og gjenkjøpsandel (kunder med ≥2 ordre i siste 90 dager).
  const convRate = useConversionRate(30);
  const repurchase = useRepurchaseRate(90);
  // Fjorårs-snapshot: samme 30-dagers kalendervindu et år bakover.
  // Bruker setFullYear(-1) i stedet for "today - 365 dager" for å unngå
  // skuddår-skliing (29. feb i skuddår mappes til 28. feb forrige år).
  const priorEndDateIso = (() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const month = d.getMonth();
    d.setFullYear(d.getFullYear() - 1);
    if (d.getMonth() !== month) {
      // Eks: 29. feb -> Date ruller over til 1. mars; klamp til siste dag i forrige måned (28. feb).
      d.setDate(0);
    }
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  const dailySnapPrior = useDailySnapshot(30, priorEndDateIso);
  const autopilot = useAutopilotDashboard();
  const adCampaigns = useAdCampaigns();
  const aiVisibility = useAiVisibility();
  const unread = useAdminNotificationsUnreadCount();

  // Salgs-pulsen: header summary. Revenue tas fra dailySnap.buckets-summen
  // for å holde teller/nevner i YoY-kalkulasjonen identiske (samme periode,
  // samme service, samme datofilter). orderStats(30) brukes kun til AOV og
  // ordreantall som er supplerende kontekst.
  const dailyRevenue = dailySnap.data?.buckets.map((b) => b.revenue) ?? [];
  const priorDailyRevenue = dailySnapPrior.data?.buckets.map((b) => b.revenue) ?? [];
  const currentTotalRevenue = dailyRevenue.reduce((a, b) => a + b, 0);
  const priorTotalRevenue = priorDailyRevenue.reduce((a, b) => a + b, 0);
  // Skiller dataset-tilstedeværelse (vist som skygge) fra revenue > 0 (vist som badge).
  const hasPriorDataset = priorDailyRevenue.length > 0;
  const hasPriorRevenue = priorTotalRevenue > 0;
  const yoyDeltaPct = hasPriorRevenue
    ? Math.round(((currentTotalRevenue - priorTotalRevenue) / priorTotalRevenue) * 100)
    : null;

  const totalOrders30 = orderStats30.data?.totalOrders ?? 0;
  const aov = orderStats30.data?.averageOrderValue ?? 0;

  // Målstrek: hvis vi har fjorårs-omsetning, bruk fjorårets snitt per dag som
  // benchmark. Ellers: fall tilbake til løpende periodes snitt (visuell horisont
  // selv uten sammenligningsgrunnlag). Begge er ekte tall, ikke gjettet mål.
  const targetPerDay = hasPriorRevenue
    ? Math.round(priorTotalRevenue / priorDailyRevenue.length)
    : dailyRevenue.length > 0
    ? Math.round(currentTotalRevenue / dailyRevenue.length)
    : null;
  const targetLabel = hasPriorRevenue
    ? t("_PulseToppen:fjoraarsSnittKrFormatnoktargetperdaDag", { formatNoktargetPerDa: formatNok(targetPerDay!) })
    : targetPerDay != null
    ? `Snitt 30d: kr ${formatOreAsKr(targetPerDay)}/dag`
    : "";

  // Driftspuls — inndata
  const pendingReview = autopilot.data?.pendingReviewCount ?? 0;

  const today = new Date();
  const isSameLocalDay = (iso: string | null | undefined) => {
    if (!iso) return false;
    const d = new Date(iso);
    return d.getFullYear() === today.getFullYear()
      && d.getMonth() === today.getMonth()
      && d.getDate() === today.getDate();
  };
  const runsToday = autopilot.data?.recentRuns.filter((r) => isSameLocalDay(r.startedAt)) ?? [];
  const runsTodayCount = runsToday.length;
  const runsBurning = runsToday.filter((r) => r.status === "running" || r.status === "queued").length;

  const overBudget = (adCampaigns.data ?? []).filter((c) => {
    if (c.budget == null || c.spent == null) return false;
    return c.spent > c.budget;
  }).length;

  const aiTrend = aiVisibility.data?.scoreTrend ?? null;
  const aiTrendBucket: Severity = aiTrend == null
    ? "neutral"
    : aiTrend < -3
    ? "alert"
    : aiTrend < 0
    ? "warn"
    : "ok";

  const reviewSeverity: Severity = pendingReview === 0 ? "info" : pendingReview > 5 ? "alert" : "warn";
  const runsSeverity: Severity = runsBurning > 0 ? "warn" : runsTodayCount > 0 ? "info" : "neutral";
  const overBudgetSeverity: Severity = overBudget === 0 ? "info" : overBudget > 1 ? "alert" : "warn";

  return (
    <section data-testid="pulse-toppen" className="space-y-3">
      <div className="flex items-baseline gap-2">
        <span className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: GOLD }}>
          Lag 1
        </span>
        <span className="text-[10px] uppercase tracking-wider text-slate-400">Pulse — sanntid</span>
      </div>

      {/* 1A · Salgs-pulsen */}
      <div className="grid grid-cols-12 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden">
        <div className="col-span-8 bg-white p-4">
          <div className="flex items-start justify-between mb-3">
            <div>
              <div className="flex items-center gap-2 mb-0.5">
                <span className="text-base font-mono text-slate-700">▥</span>
                <h2 className="text-sm font-semibold text-slate-900">Salgs-pulsen</h2>
                <span className="text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-600 uppercase tracking-wider font-medium">
                  30 dager
                </span>
                {yoyDeltaPct != null && (
                  <YoyBadge
                    deltaPct={yoyDeltaPct}
                    priorRevenue={priorTotalRevenue}
                    priorBucketCount={priorDailyRevenue.length}
                  />
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {t("pulseToppen:omsetningPerDag", { count: dailyRevenue.length })}
                {hasPriorRevenue
                  ? " · sammenlignet med i fjor"
                  : hasPriorDataset
                  ? " · ingen omsetning i samme periode i fjor"
                  : t("_PulseToppen:venterPaaFjoraarsData")}
              </p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-semibold text-slate-900 leading-none tabular-nums" data-testid="pulse-revenue-30d">
                kr {formatOreAsKr(currentTotalRevenue)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {totalOrders30} ordrer · snitt kr {formatOreAsKr(Math.round(aov))}
              </div>
            </div>
          </div>
          <div className="h-[200px]">
            <PulseLineGraph
              values={dailyRevenue}
              priorValues={hasPriorDataset ? priorDailyRevenue : null}
              targetPerDay={targetPerDay}
              targetLabel={targetLabel}
            />
          </div>
        </div>
        <div className="col-span-4 bg-white">
          <MiniKPI
            label="AOV (snitt ordreverdi)"
            value={aov > 0 ? `kr ${formatNok(Math.round(aov))}` : "—"}
            sub={totalOrders30 > 0 ? t("pulseToppen:overTotalOrders30Ordrer", { count: totalOrders30 }) : t("pulseToppen:ingenOrdrerEnnaa")}
            drillTo="Rapporter"
            onClick={goNav("rapport", "matrixcore")}
            testId="kpi-aov"
            // Task #891 — vis kun trend når vi faktisk har en AOV i nåværende
            // periode. Server returnerer null når forrige vindu mangler
            // completed ordrer, så fallback til naken verdi skjer automatisk.
            deltaPct={aov > 0 ? orderStats30.data?.aovDeltaPct ?? null : null}
          />
          {(() => {
            // Konverteringsrate-KPI bytter både visuelt uttrykk og drill-mål
            // basert på GA4-status. Når GA4 ikke er koblet sender vi
            // brukeren rett til Ga4Konfig under Koblinger-hub-en — det
            // er CTA-en tasken etterspør.
            const conv = convRate.data;
            const ga4Connected = conv?.ga4Connected === true;
            const conversion = conv?.conversionRate;
            let value = "—";
            let sub: string;
            let drillTo: string;
            let onClick: () => void;
            // Task #613 — kun vis trend når vi har en faktisk verdi i nåværende
            // periode (samme regel som badgen for omsetning). Fallback-tekstene
            // for "ikke koblet" / "venter på sync" / "henter" forblir nakne.
            let deltaPct: number | null = null;
            // Task #892 — Tooltip-tekst med rådata fra forrige periode (samme
            // form som sub-teksten for nåværende periode), slik at brukeren
            // kan vurdere om %-endringen er reell eller skyldes lite data.
            let previousLabel: string | null = null;
            if (convRate.isError) {
              sub = "kunne ikke hente";
              drillTo = "Attribusjon";
              onClick = goNav("attr", "marked");
            } else if (!conv) {
              sub={t("_PulseToppen:henter")};
              drillTo = "Attribusjon";
              onClick = goNav("attr", "marked");
            } else if (!ga4Connected) {
              sub = t("_PulseToppen:gA4IkkeKobletKobleNaa");
              drillTo = "GA4-oppsett";
              onClick = goNav("ga4", "koblinger");
            } else if (conv.awaitingFirstSync || conversion == null) {
              sub = t("_PulseToppen:venterPaaGa4Sync");
              drillTo = "GA4-oppsett";
              onClick = goNav("ga4", "koblinger");
            } else {
              const pct = conversion * 100;
              const formatted = pct >= 10 ? pct.toFixed(1) : pct.toFixed(2);
              value = `${formatted} %`;
              sub = `${conv.completedOrders} ordre / ${conv.sessions.toLocaleString("nb-NO")} sesjoner`;
              drillTo = "Attribusjon";
              onClick = goNav("attr", "marked");
              deltaPct = conv.deltaPct ?? null;
              const prev = conv.previous;
              if (prev) {
                const prevPct = prev.conversionRate != null ? prev.conversionRate * 100 : null;
                const prevPctFormatted = prevPct != null
                  ? `${prevPct >= 10 ? prevPct.toFixed(1) : prevPct.toFixed(2)} %`
                  : "—";
                previousLabel = `Forrige ${conv.windowDays}d: ${prev.completedOrders} ordre / ${prev.sessions.toLocaleString("nb-NO")} sesjoner = ${prevPctFormatted}`;
              }
            }
            return (
              <MiniKPI
                label="Konverteringsrate"
                value={value}
                sub={sub}
                drillTo={drillTo}
                onClick={onClick}
                testId="kpi-conv"
                deltaPct={deltaPct}
                previousLabel={previousLabel}
              />
            );
          })()}
          {(() => {
            // Gjenkjøpsandel — viser andel av kunder med ≥2 ordre siste
            // 90 dager. Klikk drill'er til kunde-segmenter (RFM-tab) der
            // brukeren kan jobbe videre med "Loyal" og "Champions".
            const rep = repurchase.data;
            const rate = rep?.repurchaseRate;
            let value = "—";
            let sub: string;
            // Task #613 — kun vis trend når vi har en faktisk rate i nåværende
            // periode. Fallback-tekstene ("ingen kunder", "henter", feil)
            // forblir nakne slik tasken eksplisitt krever.
            let deltaPct: number | null = null;
            // Task #892 — Tooltip viser rådata fra forrige 90d-vindu slik at
            // brukeren ser om endringen er reell eller skyldes få kunder.
            let previousLabel: string | null = null;
            if (repurchase.isError) {
              sub = "kunne ikke hente";
            } else if (!rep) {
              sub={t("_PulseToppen:henter")};
            } else if (rate == null) {
              sub={t("_PulseToppen:ingenKunderSiste90d")};
            } else {
              value = `${(rate * 100).toFixed(1)} %`;
              sub =  t("_PulseToppen:reprepeatCustomersAvReptotalcustomersKunder90d", { reprepeatCustomers: rep.repeatCustomers, reptotalCustomers: rep.totalCustomers });
              deltaPct = rep.deltaPct ?? null;
              const prev = rep.previous;
              if (prev) {
                const prevPctFormatted = prev.repurchaseRate != null
                  ? `${(prev.repurchaseRate * 100).toFixed(1)} %`
                  : "—";
                previousLabel =  t("_PulseToppen:forrigeRepwindowdaysDPrevrepeatcustomersAv", { repwindowDays: rep.windowDays, prevrepeatCustomers: prev.repeatCustomers, prevtotalCustomers: prev.totalCustomers, prevPctFormatted: prevPctFormatted });
              }
            }
            return (
              <MiniKPI
                label={t("_PulseToppen:gjenkjoepsandel")}
                value={value}
                sub={sub}
                drillTo="Kunder (RFM)"
                onClick={goNav("kunder", "nettbutikk")}
                testId="kpi-repeat"
                deltaPct={deltaPct}
                previousLabel={previousLabel}
              />
            );
          })()}
          <MiniKPI
            label="Kanselleringer"
            value={orderStats30.data ? String(orderStats30.data.cancelledOrders) : "—"}
            sub={orderStats30.data ? `av ${orderStats30.data.totalOrders} ordrer 30d` : "—"}
            drillTo="Ordre"
            onClick={goNav("ordre", "nettbutikk")}
            testId="kpi-churn"
            // Task #891 — invertert fargelogikk: færre kanselleringer (↓) er
            // grønt, flere (↑) er rødt. Server returnerer null når forrige
            // periode hadde 0 kanselleringer, så naken verdi vises der.
            deltaPct={orderStats30.data?.cancelledDeltaPct ?? null}
            invertDeltaColors
          />
        </div>
      </div>

      {/* 1B · Driftspuls */}
      <div className="grid grid-cols-4 gap-2">
        <DriftChip
          label="venter godkjenning"
          count={pendingReview === 0 ? t("pulseToppen:ingenIKoe") : t("pulseToppen:pendingReviewGodkjenninger", { count: pendingReview })}
          severity={reviewSeverity}
          drillTo="ReviewQueue"
          icon="◷"
          onClick={goNav("review", "innhold")}
          testId="drift-review"
        />
        <DriftChip
          label={runsBurning > 0 ? `${runsBurning} brenner` : "siste 24t"}
          count={runsTodayCount === 0 ? t("_PulseToppen:ingenKjoeringer") : t("_PulseToppen:runsTodayCountKjoeringRunstodaycount1erIDag", { runsTodayCount1er: runsTodayCount === 1 ? "" : "er" })}
          severity={runsSeverity}
          drillTo="Autopilot"
          icon="↻"
          onClick={goNav("auto", "innhold")}
          testId="drift-runs"
        />
        <DriftChip
          label="over budsjett"
          count={overBudget === 0 ? "Alle innenfor budsjett" : t("_PulseToppen:overBudgetKampanjeOverbudget1R", { overBudget: overBudget, overBudget1__r: overBudget === 1 ? "" : "r" })}
          severity={overBudgetSeverity}
          drillTo="KampanjeHub"
          icon="!"
          onClick={goNav("kamp", "marked")}
          testId="drift-budget"
        />
        <DriftChip
          label={aiTrend != null ? t("pulseToppen:sisteUkeTrend", { trend: `${aiTrend > 0 ? "+" : ""}${aiTrend.toFixed(1)}` }) : t("pulseToppen:ikkeMaaltEnnaa")}
          count={
            aiVisibility.data?.currentScore != null
              ? `LLM-synlighet ${aiVisibility.data.currentScore.toFixed(0)}`
              : "LLM-synlighet —"
          }
          severity={aiTrendBucket}
          drillTo="SEO-radar"
          onClick={goNav("radar", "innhold")}
          icon="◎"
          testId="drift-llm"
        />
      </div>

      {/* 1C · AI-pulsen — Insights-motor (Task #612 / bolk 6) */}
      <AiPulseStripe goNav={goNav} />
    </section>
  );
}

// AI-pulsen — daglig anbefaling fra Insights-motoren.
// Server bygger én rad per dag i ai_pulse_insights; klienten viser den
// med primær-CTA og "Ikke i dag"-knapp. Klikk logges som "acted" eller
// "skipped" til marketing_knowledge_base for læringssløyfe.
function AiPulseStripe({
  goNav,
}: {
  goNav: (id: string, hub: HubKey) => () => void;
}) {
  const { data, isLoading, isError } = useAiPulseToday();
  const skipMut = useSkipAiPulse();
  const actMut = useActAiPulse();

  const SEV_TONE: Record<AiPulseSeverity, { bg: string; pillBg: string; pillFg: string; border: string }> = {
    info:  { bg: "bg-stone-50",  pillBg: "#FAF3DC", pillFg: "#8B6F1A", border: GOLD },
    warn:  { bg: "bg-amber-50",  pillBg: "#FEF3C7", pillFg: "#92400E", border: "#F59E0B" },
    alert: { bg: "bg-rose-50",   pillBg: "#FEE2E2", pillFg: "#991B1B", border: "#DC2626" },
  };

  if (isLoading) {
    return (
      <div
        className="border border-l-2 border-slate-200 px-5 py-4 bg-stone-50 text-slate-800 rounded-md"
        style={{ borderLeftColor: GOLD }}
        data-testid="pulse-ai-stripe-loading"
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 flex items-center justify-center flex-shrink-0 rounded" style={{ backgroundColor: GOLD }}>
            <span className="text-slate-900 text-xs font-bold">AI</span>
          </div>
          <span className="text-[12px] text-slate-500">Henter dagens anbefaling …</span>
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div
        className="border border-l-2 border-slate-200 px-5 py-4 bg-stone-50 text-slate-700 rounded-md"
        style={{ borderLeftColor: GOLD }}
        data-testid="pulse-ai-stripe-error"
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 flex items-center justify-center flex-shrink-0 rounded" style={{ backgroundColor: GOLD }}>
            <span className="text-slate-900 text-xs font-bold">AI</span>
          </div>
          <span className="text-[12px]">{t("_PulseToppen:aIPulsenErIkkeTilgjengelig")}</span>
        </div>
      </div>
    );
  }

  const insight = data.insight;
  const sev = SEV_TONE[insight.severity];
  const isDismissed = insight.status === "skipped" || insight.status === "acted";
  const canAct = !!insight.actionLabel && !!insight.actionTab && !!insight.actionHub;
  const handleAct = () => {
    if (!canAct) return;
    actMut.mutate(insight.id);
    goNav(insight.actionTab!, insight.actionHub! as HubKey)();
  };
  const handleSkip = () => {
    skipMut.mutate(insight.id);
  };

  return (
    <div
      className={`border border-l-2 border-slate-200 px-5 py-4 ${sev.bg} text-slate-800 rounded-md`}
      style={{ borderLeftColor: sev.border }}
      data-testid="pulse-ai-stripe"
    >
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 flex items-center justify-center flex-shrink-0 rounded" style={{ backgroundColor: GOLD }}>
          <span className="text-slate-900 text-xs font-bold">AI</span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-[10px] uppercase tracking-[0.18em] font-bold text-slate-700">
              AI-pulsen
            </span>
            <span
              className="text-[10px] px-1.5 py-0.5 uppercase tracking-wider font-medium rounded-sm"
              style={{ backgroundColor: sev.pillBg, color: sev.pillFg }}
              data-testid="text-ai-pulse-severity"
            >
              {insight.severity === "alert" ? "Kritisk" : insight.severity === "warn" ? "Varsel" : "Innsikt"}
            </span>
            {insight.llmFallbackUsed && (
              <span
                className="text-[10px] px-1.5 py-0.5 uppercase tracking-wider font-medium rounded-sm bg-slate-200 text-slate-600"
                title={t("_PulseToppen:anbefalingFraRegelmotorenSpraakmodellIkk")}
              >
                Regelmotor
              </span>
            )}
          </div>
          <h4
            className="text-[14px] font-semibold leading-snug text-slate-900 mb-1"
            data-testid="text-ai-pulse-title"
          >
            {insight.title}
          </h4>
          <p
            className="text-[13px] leading-snug text-slate-700"
            data-testid="text-ai-pulse-message"
          >
            {insight.message}
          </p>
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            {canAct && !isDismissed && (
              <button
                type="button"
                onClick={handleAct}
                disabled={actMut.isPending}
                className="text-[12px] font-medium px-3 py-1.5 rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                data-testid="button-ai-pulse-act"
              >
                {insight.actionLabel}
              </button>
            )}
            {!isDismissed && (
              <button
                type="button"
                onClick={handleSkip}
                disabled={skipMut.isPending}
                className="text-[12px] font-medium px-3 py-1.5 rounded border border-slate-300 text-slate-600 hover:bg-white disabled:opacity-50"
                data-testid="button-ai-pulse-skip"
              >
                Ikke i dag
              </button>
            )}
            {insight.status === "skipped" && (
              <span className="text-[11px] text-slate-500" data-testid="status-ai-pulse-skipped">
                Hoppet over — kommer ny i morgen.
              </span>
            )}
            {insight.status === "acted" && (
              <span className="text-[11px] text-emerald-700" data-testid="status-ai-pulse-acted">
                {t("_PulseToppen:registrertSomHandletPaa")}
              </span>
            )}
            <AiPulseHistoryPopover />
          </div>
        </div>
      </div>
    </div>
  );
}

// Task #619 — Historikk-popover. Viser nyeste anbefalinger med dato, signal
// og status. Filtrering på status (alle / handlet / avvist / vist) lar admin
// se hvor ofte motoren faktisk traff. Dataen hentes lazy — først når
// brukeren åpner popoveren — så vi ikke laster historikk for alle som åpner
// admin-shellen.
function AiPulseHistoryPopover() {
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<AiPulseHistoryStatusFilter>("all");
  const { data, isLoading, isError } = useAiPulseHistory({ limit: 30, status: filter, enabled: open });

  useEffect(() => {
    if (!open) return;
    const handlePointer = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const items = data?.items ?? [];
  const fallbackCount = items.filter((i) => i.llmFallbackUsed).length;

  return (
    <span ref={wrapperRef} className="relative inline-flex ml-auto">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-[11px] font-medium text-slate-500 hover:text-slate-800 underline underline-offset-2"
        data-testid="button-ai-pulse-history"
        aria-expanded={open}
      >
        Historikk
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="AI-pulsen — historikk"
          data-testid="popover-ai-pulse-history"
          className="absolute z-50 right-0 top-full mt-2 w-[420px] max-h-[460px] overflow-hidden bg-white border border-slate-200 rounded-md shadow-xl flex flex-col"
        >
          <div className="px-3 py-2 border-b border-slate-100 flex items-center gap-2">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-700 mr-1">
              Historikk
            </span>
            {(["all", "acted", "skipped", "shown"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                data-testid={`filter-ai-pulse-history-${f}`}
                className={`text-[11px] px-2 py-0.5 rounded-sm border ${
                  filter === f
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {f === "all" ? "Alle" : f === "acted" ? "Handlet" : f === "skipped" ? "Avvist" : "Vist"}
              </button>
            ))}
          </div>
          <div className="overflow-y-auto flex-1">
            {isLoading && (
              <div className="px-3 py-4 text-[12px] text-slate-500" data-testid="text-ai-pulse-history-loading">
                Henter …
              </div>
            )}
            {isError && (
              <div className="px-3 py-4 text-[12px] text-rose-700" data-testid="text-ai-pulse-history-error">
                Kunne ikke hente historikk.
              </div>
            )}
            {!isLoading && !isError && items.length === 0 && (
              <div className="px-3 py-4 text-[12px] text-slate-500" data-testid="text-ai-pulse-history-empty">
                {t("_PulseToppen:ingenAnbefalingerEnnaaForDette")}
              </div>
            )}
            {!isLoading && !isError && items.length > 0 && (
              <ul className="divide-y divide-slate-100" data-testid="list-ai-pulse-history">
                {items.map((item) => (
                  <AiPulseHistoryRow key={item.id} item={item} />
                ))}
              </ul>
            )}
          </div>
          {!isLoading && !isError && items.length > 0 && (
            <div
              className="px-3 py-2 border-t border-slate-100 text-[11px] text-slate-500 flex justify-between"
              data-testid="text-ai-pulse-history-summary"
            >
              <span>{items.length} anbefalinger</span>
              <span>{fallbackCount} fra regelmotor</span>
            </div>
          )}
        </div>
      )}
    </span>
  );
}

const STATUS_LABELS: Record<AiPulseInsightRow["status"], { label: string; className: string }> = {
  pending: { label: "Venter", className: "bg-slate-100 text-slate-600" },
  shown:   { label: "Vist",   className: "bg-slate-100 text-slate-700" },
  skipped: { label: "Avvist", className: "bg-amber-100 text-amber-800" },
  acted:   { label: "Handlet", className: "bg-emerald-100 text-emerald-800" },
};

function AiPulseHistoryRow({ item }: { item: AiPulseInsightRow }) {
  const status = STATUS_LABELS[item.status];
  return (
    <li className="px-3 py-2" data-testid={`row-ai-pulse-history-${item.id}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-mono text-slate-500 tabular-nums" data-testid={`text-ai-pulse-history-date-${item.id}`}>
          {item.dateKey}
        </span>
        <span
          className={`text-[10px] px-1.5 py-0.5 uppercase tracking-wider font-medium rounded-sm ${status.className}`}
          data-testid={`status-ai-pulse-history-${item.id}`}
        >
          {status.label}
        </span>
      </div>
      <div className="text-[12px] text-slate-900 font-medium leading-snug mt-0.5" data-testid={`text-ai-pulse-history-title-${item.id}`}>
        {item.title}
      </div>
      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
        <span data-testid={`text-ai-pulse-history-signal-${item.id}`}>{item.signalType}</span>
        {item.llmFallbackUsed && (
          <span
            className="text-[10px] px-1 py-px rounded-sm bg-slate-100 text-slate-500"
            title={t("_PulseToppen:fraRegelmotorSpraakmodellIkkeTilgjengeli")}
            data-testid={`badge-ai-pulse-history-fallback-${item.id}`}
          >
            Regelmotor
          </span>
        )}
      </div>
    </li>
  );
}
