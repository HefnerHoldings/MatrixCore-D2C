import { ACCENTS } from "./_shell";
import { useNerveNavSelect, useNerveHubSelect } from "./_shell";
import {
  formatNok,
  useAdCampaigns,
  useAdminNotificationsUnreadCount,
  useAiVisibility,
  useAutopilotDashboard,
  useDailySnapshot,
  useOrderStats,
} from "@/hooks/useAdminApi";
import type { HubKey } from "./_shell";

const GOLD = "#D4AF37";

type Severity = "ok" | "info" | "warn" | "alert" | "neutral";

const SEV_STYLES: Record<Severity, { wrap: string; icon: string; label: string }> = {
  ok:      { wrap: "border-emerald-300 bg-emerald-50 hover:bg-emerald-100", icon: "text-emerald-600", label: "text-emerald-900" },
  info:    { wrap: "border-slate-200 bg-white hover:bg-slate-50",           icon: "text-slate-500",   label: "text-slate-800" },
  warn:    { wrap: "border-amber-300 bg-amber-50 hover:bg-amber-100",       icon: "text-amber-700",   label: "text-amber-900" },
  alert:   { wrap: "border-rose-300 bg-rose-50 hover:bg-rose-100",          icon: "text-rose-700",    label: "text-rose-900" },
  neutral: { wrap: "border-slate-200 bg-white hover:bg-slate-50",           icon: "text-slate-400",   label: "text-slate-700" },
};

function PulseLineGraph({ values, targetPerDay }: { values: number[]; targetPerDay: number | null }) {
  if (values.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-[12px] text-slate-400">
        Ingen daglige tall ennå.
      </div>
    );
  }
  const w = 760;
  const h = 200;
  const pad = 24;
  const maxRaw = Math.max(...values, targetPerDay ?? 0, 1);
  const maxY = maxRaw * 1.15;
  const xStep = values.length > 1 ? (w - pad * 2) / (values.length - 1) : 0;
  const toY = (v: number) => h - pad - (v / maxY) * (h - pad * 2);
  const path = values
    .map((v, i) => `${i === 0 ? "M" : "L"} ${pad + i * xStep} ${toY(v)}`)
    .join(" ");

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
            Snitt 30d: kr {formatNok(targetPerDay!)}/dag
          </text>
        </>
      )}
      <path d={path} fill="none" stroke="#1c1917" strokeWidth={2.5} />
      <circle cx={lastX} cy={lastY} r={5} fill="#1c1917" />
      <circle cx={lastX} cy={lastY} r={9} fill="#1c1917" fillOpacity={0.15} />
      <g transform={`translate(${pad}, ${h - 6})`}>
        <line x1={0} x2={14} y1={-2} y2={-2} stroke="#1c1917" strokeWidth={2.5} />
        <text x={18} y={1} fontSize="10" fill="#57534e">Faktisk omsetning per dag</text>
        <text x={170} y={1} fontSize="10" fill="#a8a29e" fontStyle="italic">Fjorår-sammenligning kommer</text>
      </g>
    </svg>
  );
}

function MiniKPI({
  label, value, sub, drillTo, onClick, testId,
}: {
  label: string;
  value: string;
  sub: string;
  drillTo: string;
  onClick?: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="group block w-full text-left bg-white px-4 py-3 hover:bg-slate-50 transition-colors border-b border-slate-100 last:border-b-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
    >
      <div className="flex items-start justify-between mb-1">
        <span className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">{label}</span>
        <span className="text-[12px] text-slate-300 group-hover:text-slate-600 transition-colors">›</span>
      </div>
      <div className="text-xl font-semibold text-slate-900 leading-none tabular-nums">{value}</div>
      <div className="text-[11px] mt-1 text-slate-500">
        {sub}
        <span className="text-slate-400 ml-1">→ {drillTo}</span>
      </div>
    </button>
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

export default function PulseToppen() {
  const onNavSelect = useNerveNavSelect();
  const onHubSelect = useNerveHubSelect();
  const goNav = (id: string, hub: HubKey) => () => onNavSelect?.(id, hub);
  const goHub = (hub: HubKey) => () => onHubSelect?.(hub);

  const orderStats30 = useOrderStats(30);
  const dailySnap = useDailySnapshot(30);
  const autopilot = useAutopilotDashboard();
  const adCampaigns = useAdCampaigns();
  const aiVisibility = useAiVisibility();
  const unread = useAdminNotificationsUnreadCount();

  // Salgs-pulsen: header summary
  const totalRevenue30 = orderStats30.data?.totalRevenue ?? 0;
  const totalOrders30 = orderStats30.data?.totalOrders ?? 0;
  const aov = orderStats30.data?.averageOrderValue ?? 0;

  const dailyRevenue = dailySnap.data?.buckets.map((b) => b.revenue) ?? [];
  // Baseline-strek: snitt omsetning per dag over perioden. Vises som referanse
  // til ekte mål er koblet inn. Hopper over når vi mangler data.
  const targetPerDay = dailyRevenue.length > 0
    ? Math.round(dailyRevenue.reduce((a, b) => a + b, 0) / dailyRevenue.length)
    : null;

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
              </div>
              <p className="text-[11px] text-slate-500">Omsetning per dag · {dailyRevenue.length} dagsbøtter</p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-semibold text-slate-900 leading-none tabular-nums" data-testid="pulse-revenue-30d">
                kr {formatNok(totalRevenue30)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {totalOrders30} ordrer · snitt kr {formatNok(Math.round(aov))}
              </div>
            </div>
          </div>
          <div className="h-[200px]">
            <PulseLineGraph values={dailyRevenue} targetPerDay={targetPerDay} />
          </div>
        </div>
        <div className="col-span-4 bg-white">
          <MiniKPI
            label="AOV (snitt ordreverdi)"
            value={aov > 0 ? `kr ${formatNok(Math.round(aov))}` : "—"}
            sub={totalOrders30 > 0 ? `over ${totalOrders30} ordrer` : "ingen ordrer ennå"}
            drillTo="Rapporter"
            onClick={goNav("rapport", "matrixcore")}
            testId="kpi-aov"
          />
          <MiniKPI
            label="Konverteringsrate"
            value="—"
            sub="GA4-data ikke koblet"
            drillTo="Attribusjon"
            onClick={goNav("attr", "marked")}
            testId="kpi-conv"
          />
          <MiniKPI
            label="Gjenkjøpsandel"
            value="—"
            sub="aggregat kommer"
            drillTo="Kunder (RFM)"
            onClick={goNav("kunder", "nettbutikk")}
            testId="kpi-repeat"
          />
          <MiniKPI
            label="Kanselleringer"
            value={orderStats30.data ? String(orderStats30.data.cancelledOrders) : "—"}
            sub={orderStats30.data ? `av ${orderStats30.data.totalOrders} ordrer 30d` : "—"}
            drillTo="Ordre"
            onClick={goNav("ordre", "nettbutikk")}
            testId="kpi-churn"
          />
        </div>
      </div>

      {/* 1B · Driftspuls */}
      <div className="grid grid-cols-4 gap-2">
        <DriftChip
          label="venter godkjenning"
          count={pendingReview === 0 ? "Ingen i kø" : `${pendingReview} godkjenning${pendingReview === 1 ? "" : "er"}`}
          severity={reviewSeverity}
          drillTo="ReviewQueue"
          icon="◷"
          onClick={goNav("review", "innhold")}
          testId="drift-review"
        />
        <DriftChip
          label={runsBurning > 0 ? `${runsBurning} brenner` : "siste 24t"}
          count={runsTodayCount === 0 ? "Ingen kjøringer" : `${runsTodayCount} kjøring${runsTodayCount === 1 ? "" : "er"} i dag`}
          severity={runsSeverity}
          drillTo="Autopilot"
          icon="↻"
          onClick={goNav("auto", "innhold")}
          testId="drift-runs"
        />
        <DriftChip
          label="over budsjett"
          count={overBudget === 0 ? "Alle innenfor budsjett" : `${overBudget} kampanje${overBudget === 1 ? "" : "r"}`}
          severity={overBudgetSeverity}
          drillTo="KampanjeHub"
          icon="!"
          onClick={goNav("kamp", "marked")}
          testId="drift-budget"
        />
        <DriftChip
          label={aiTrend != null ? `siste uke (${aiTrend > 0 ? "+" : ""}${aiTrend.toFixed(1)} %)` : "ikke målt ennå"}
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

      {/* 1C · AI-pulsen — plassholder fram til Innsikt-motoren (bolk 6) */}
      <div
        className="border border-l-2 border-slate-200 px-5 py-4 bg-stone-50 text-slate-800 rounded-md"
        style={{ borderLeftColor: GOLD }}
        data-testid="pulse-ai-stripe"
      >
        <div className="flex items-start gap-3">
          <div
            className="w-8 h-8 flex items-center justify-center flex-shrink-0 rounded"
            style={{ backgroundColor: GOLD }}
          >
            <span className="text-slate-900 text-xs font-bold">AI</span>
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] uppercase tracking-[0.18em] font-bold text-slate-700">
                AI-pulsen
              </span>
              <span
                className="text-[10px] px-1.5 py-0.5 uppercase tracking-wider font-medium"
                style={{ backgroundColor: "#FAF3DC", color: "#8B6F1A" }}
              >
                Kommer
              </span>
            </div>
            <p className="text-[13px] leading-snug text-slate-700">
              Dagens viktigste forslag fra Innsikt-motoren havner her — én anbefaling per dag basert på salg,
              kampanjer, drift og innhold. Hvert forslag får ferdige handlingsvalg (utfør, utsett eller avvis)
              og lærer av valgene dine.
            </p>
            <div className="flex items-center gap-3 mt-3">
              <span className="text-[11px] text-slate-500">
                Bygges som bolk 6 i dashboard-planen · regelmotor → språkmodell → læringssløyfe
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
