import {
  TrendingUp, TrendingDown, ArrowRight, AlertTriangle,
  CheckCircle2, Clock, Sparkles, ChevronRight, Activity,
  Target, Users, ShoppingBag, Eye, Zap, Bot, FileText,
  Search, Calendar, Plus, ExternalLink,
} from "lucide-react";

const GOLD = "#D4AF37";

function Sparkbar({ values, color = GOLD, h = 28 }: { values: number[]; color?: string; h?: number }) {
  const max = Math.max(...values, 1);
  const w = 4;
  const gap = 2;
  return (
    <svg width={(w + gap) * values.length} height={h} className="inline-block">
      {values.map((v, i) => {
        const bh = (v / max) * h;
        return <rect key={i} x={i * (w + gap)} y={h - bh} width={w} height={bh} fill={color} opacity={0.85} />;
      })}
    </svg>
  );
}

function LineGraph() {
  // 30 days. Two series: actual and prior year
  const actual = [
    42, 38, 51, 47, 55, 60, 58, 49, 53, 62, 71, 68, 75, 82, 78,
    85, 91, 88, 96, 102, 98, 105, 112, 108, 95, 88, 92, 99, 110, 118,
  ];
  const prior = [
    35, 40, 38, 42, 45, 48, 50, 47, 52, 55, 58, 60, 62, 65, 68,
    70, 72, 75, 73, 78, 80, 83, 85, 88, 86, 84, 87, 90, 92, 95,
  ];
  const w = 760;
  const h = 200;
  const pad = 24;
  const maxY = 130;
  const target = 100;
  const xStep = (w - pad * 2) / (actual.length - 1);
  const toPath = (vals: number[]) =>
    vals
      .map((v, i) => `${i === 0 ? "M" : "L"} ${pad + i * xStep} ${h - pad - (v / maxY) * (h - pad * 2)}`)
      .join(" ");
  const areaPath =
    toPath(prior) +
    ` L ${pad + (prior.length - 1) * xStep} ${h - pad}` +
    ` L ${pad} ${h - pad} Z`;
  const targetY = h - pad - (target / maxY) * (h - pad * 2);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full">
      {/* grid */}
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
      {/* prior year shadow */}
      <path d={areaPath} fill={GOLD} fillOpacity={0.08} />
      <path d={toPath(prior)} fill="none" stroke={GOLD} strokeOpacity={0.4} strokeWidth={1.5} strokeDasharray="4 3" />
      {/* target line */}
      <line x1={pad} x2={w - pad} y1={targetY} y2={targetY} stroke="#16a34a" strokeWidth={1.5} strokeDasharray="2 4" />
      <text x={w - pad - 6} y={targetY - 4} fontSize="10" fill="#16a34a" textAnchor="end" fontWeight="600">
        Mål 100k/dag
      </text>
      {/* actual line */}
      <path d={toPath(actual)} fill="none" stroke="#1c1917" strokeWidth={2.5} />
      {/* last point */}
      {(() => {
        const i = actual.length - 1;
        const x = pad + i * xStep;
        const y = h - pad - (actual[i] / maxY) * (h - pad * 2);
        return (
          <>
            <circle cx={x} cy={y} r={5} fill="#1c1917" />
            <circle cx={x} cy={y} r={9} fill="#1c1917" fillOpacity={0.15} />
          </>
        );
      })()}
      {/* legend */}
      <g transform={`translate(${pad}, ${h - 6})`}>
        <line x1={0} x2={14} y1={-2} y2={-2} stroke="#1c1917" strokeWidth={2.5} />
        <text x={18} y={1} fontSize="10" fill="#57534e">Faktisk</text>
        <line x1={70} x2={84} y1={-2} y2={-2} stroke={GOLD} strokeWidth={1.5} strokeDasharray="4 3" />
        <text x={88} y={1} fontSize="10" fill="#57534e">I fjor</text>
      </g>
    </svg>
  );
}

function MiniKPI({
  label, value, delta, deltaPositive, sparkValues, drillTo, icon: Icon,
}: {
  label: string; value: string; delta: string; deltaPositive: boolean;
  sparkValues: number[]; drillTo: string; icon: React.ElementType;
}) {
  return (
    <a href="#" className="group block bg-white px-4 py-3 hover:bg-stone-50 transition-colors border-b border-stone-200 last:border-b-0">
      <div className="flex items-start justify-between mb-1">
        <div className="flex items-center gap-1.5">
          <Icon className="w-3.5 h-3.5 text-stone-400" strokeWidth={1.5} />
          <span className="text-[11px] uppercase tracking-wider text-stone-500 font-medium">{label}</span>
        </div>
        <ChevronRight className="w-3.5 h-3.5 text-stone-300 group-hover:text-stone-600 transition-colors" />
      </div>
      <div className="flex items-end justify-between">
        <div>
          <div className="text-xl font-semibold text-stone-900 leading-none">{value}</div>
          <div className={`text-[11px] mt-1 flex items-center gap-1 ${deltaPositive ? "text-green-700" : "text-red-700"}`}>
            {deltaPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
            {delta}
            <span className="text-stone-400 ml-1">→ {drillTo}</span>
          </div>
        </div>
        <Sparkbar values={sparkValues} color={deltaPositive ? "#16a34a" : "#dc2626"} h={24} />
      </div>
    </a>
  );
}

function DriftChip({
  label, count, severity, drillTo, icon: Icon,
}: {
  label: string; count: string; severity: "info" | "warn" | "alert" | "ok"; drillTo: string; icon: React.ElementType;
}) {
  const styles = {
    info:  "border-stone-300 bg-white text-stone-700 hover:bg-stone-50",
    warn:  "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100",
    alert: "border-red-300 bg-red-50 text-red-900 hover:bg-red-100",
    ok:    "border-green-300 bg-green-50 text-green-900 hover:bg-green-100",
  }[severity];
  return (
    <a href="#" className={`flex items-center gap-2.5 px-3 py-2.5 border ${styles} transition-colors group`}>
      <Icon className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-medium leading-tight">{count}</div>
        <div className="text-[11px] opacity-70 leading-tight mt-0.5">{label} → {drillTo}</div>
      </div>
      <ChevronRight className="w-3.5 h-3.5 opacity-40 group-hover:opacity-100 flex-shrink-0" />
    </a>
  );
}

function SectionCard({
  title, subtitle, children, drillLabel, severity = "neutral",
}: {
  title: string; subtitle: string; children: React.ReactNode; drillLabel: string;
  severity?: "neutral" | "good" | "warn" | "alert";
}) {
  const sevColor = {
    neutral: "bg-stone-100 text-stone-600",
    good: "bg-green-100 text-green-800",
    warn: "bg-amber-100 text-amber-800",
    alert: "bg-red-100 text-red-800",
  }[severity];
  return (
    <div className="bg-white border border-stone-200">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
            <span className={`text-[10px] px-1.5 py-0.5 ${sevColor} uppercase tracking-wider font-medium`}>
              {severity === "neutral" ? "OK" : severity === "good" ? "Over mål" : severity === "warn" ? "Følg med" : "Handle"}
            </span>
          </div>
          <p className="text-[11px] text-stone-500 mt-0.5">{subtitle}</p>
        </div>
        <a href="#" className="text-[11px] text-stone-600 hover:text-stone-900 flex items-center gap-1 font-medium">
          {drillLabel} <ChevronRight className="w-3 h-3" />
        </a>
      </div>
      <div>{children}</div>
    </div>
  );
}

function ActionCard({
  text, actions, kind = "suggest",
}: {
  text: string; actions: { label: string; primary?: boolean }[]; kind?: "suggest" | "warn" | "info";
}) {
  const bg = kind === "warn" ? "bg-amber-50 border-amber-200" : kind === "info" ? "bg-stone-50 border-stone-200" : "bg-stone-900 border-stone-900 text-stone-50";
  const textColor = kind === "suggest" ? "text-stone-100" : "text-stone-700";
  return (
    <div className={`${bg} border-l-2 px-3 py-2.5 mx-3 my-2.5`}>
      <div className="flex items-start gap-2 mb-2">
        <Sparkles className={`w-3.5 h-3.5 mt-0.5 flex-shrink-0 ${kind === "suggest" ? "text-amber-300" : "text-amber-600"}`} strokeWidth={1.5} />
        <p className={`text-[12px] leading-snug ${textColor}`}>{text}</p>
      </div>
      <div className="flex gap-1.5 ml-5">
        {actions.map((a, i) => (
          <button
            key={i}
            className={`text-[11px] px-2.5 py-1 transition-colors ${
              a.primary
                ? kind === "suggest" ? "bg-amber-300 text-stone-900 hover:bg-amber-200" : "bg-stone-900 text-white hover:bg-stone-800"
                : kind === "suggest" ? "border border-stone-600 text-stone-200 hover:bg-stone-800" : "border border-stone-300 text-stone-700 hover:bg-stone-100"
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Dashboard() {
  return (
    <div className="min-h-screen bg-stone-100" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* === HEADER === */}
      <header className="bg-white border-b border-stone-200">
        <div className="px-6 py-4 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-7 h-7 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
                <span className="text-stone-900 text-xs font-bold">RT</span>
              </div>
              <h1 className="text-base font-semibold text-stone-900 tracking-tight">Salgs-dashboard</h1>
              <span className="text-[11px] px-2 py-0.5 bg-stone-100 text-stone-600 uppercase tracking-wider font-medium">
                Ditt Produkt
              </span>
            </div>
            <p className="text-[11px] text-stone-500 mt-1.5">Fredag 24. april 2026 · Sist oppdatert kl. 09:14</p>
          </div>
          <div className="flex items-center gap-2">
            {["I dag", "7 d", "30 d", "90 d", "Egendefinert"].map((p, i) => (
              <button
                key={p}
                className={`text-[11px] px-2.5 py-1.5 transition-colors ${
                  i === 2 ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                {p}
              </button>
            ))}
            <div className="w-px h-5 bg-stone-200 mx-2" />
            <button className="text-[11px] px-3 py-1.5 border border-stone-300 text-stone-700 hover:bg-stone-50 flex items-center gap-1.5">
              <Plus className="w-3 h-3" /> Ny kampanje
            </button>
          </div>
        </div>
      </header>

      <div className="p-5 space-y-5">

        {/* ============================================================== */}
        {/* LAG 1: PULSE                                                   */}
        {/* ============================================================== */}
        <div>
          <div className="flex items-baseline justify-between mb-2.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: GOLD }}>
                Lag 1
              </span>
              <span className="text-[10px] uppercase tracking-wider text-stone-400">Pulse</span>
            </div>
          </div>

          {/* 1A: Salgs-pulsen */}
          <div className="grid grid-cols-12 gap-px bg-stone-200 border border-stone-200">
            <div className="col-span-8 bg-white p-4">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <div className="flex items-center gap-2 mb-0.5">
                    <Activity className="w-4 h-4 text-stone-700" strokeWidth={1.5} />
                    <h2 className="text-sm font-semibold text-stone-900">Salgs-pulsen</h2>
                    <span className="text-[10px] px-1.5 py-0.5 bg-green-100 text-green-800 uppercase tracking-wider font-medium">
                      +18 % vs i fjor
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-500">Omsetning per dag · 30 dager · sammenlignet med i fjor</p>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-semibold text-stone-900 leading-none">2 847 320 kr</div>
                  <div className="text-[11px] text-stone-500 mt-1">372 ordrer · snitt 7 654 kr</div>
                </div>
              </div>
              <div className="h-[200px]">
                <LineGraph />
              </div>
            </div>
            <div className="col-span-4 bg-white">
              <MiniKPI
                label="AOV (snitt)"
                value="7 654 kr"
                delta="+4.2 %"
                deltaPositive
                sparkValues={[5, 6, 4, 7, 6, 8, 7, 9, 8, 10, 9, 11]}
                drillTo="Produkt­økonomi"
                icon={ShoppingBag}
              />
              <MiniKPI
                label="Konverteringsrate"
                value="3.42 %"
                delta="+0.4 pp"
                deltaPositive
                sparkValues={[3, 4, 3, 5, 4, 6, 5, 5, 6, 7, 6, 8]}
                drillTo="Trakt-rapport"
                icon={Target}
              />
              <MiniKPI
                label="Repeat-rate"
                value="28.7 %"
                delta="+2.1 pp"
                deltaPositive
                sparkValues={[4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10]}
                drillTo="KundeHub (RFM)"
                icon={Users}
              />
              <MiniKPI
                label="Churn / kanselleringer"
                value="4.8 %"
                delta="+1.1 pp"
                deltaPositive={false}
                sparkValues={[3, 4, 5, 4, 6, 5, 7, 6, 8, 7, 9, 8]}
                drillTo="KundeHub"
                icon={Eye}
              />
            </div>
          </div>

          {/* 1B: Drift-stripe */}
          <div className="mt-3 grid grid-cols-4 gap-2">
            <DriftChip label="venter" count="5 godkjenninger" severity="warn" drillTo="ReviewQueue" icon={Clock} />
            <DriftChip label="i dag (1 brenner)" count="3 kjøringer" severity="warn" drillTo="Autopilot" icon={Zap} />
            <DriftChip label="over budsjett" count="2 kampanjer" severity="alert" drillTo="KampanjeHub" icon={AlertTriangle} />
            <DriftChip label="siste 7 dager" count="LLM-synlighet -8 %" severity="warn" drillTo="SEO/LLM" icon={Search} />
          </div>

          {/* 1C: AI-pulsen */}
          <div className="mt-3 bg-stone-900 text-stone-100 border-l-2 px-5 py-4" style={{ borderLeftColor: GOLD }}>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 flex items-center justify-center flex-shrink-0" style={{ backgroundColor: GOLD }}>
                <Bot className="w-4 h-4 text-stone-900" strokeWidth={2} />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: GOLD }}>
                    AI-puls — toppforslag
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 bg-red-500/20 text-red-300 uppercase tracking-wider font-medium">
                    Kritisk
                  </span>
                </div>
                <p className="text-[14px] leading-snug">
                  Kostnad per ordre steg <strong className="text-white">23 %</strong> siste uke — hovedårsaken er
                  Meta-kampanje <strong className="text-white">«Sommer-2026 · Variant B»</strong> med CTR 0.6 % og
                  CPA 1 240 kr (mål: 700 kr). Foreslår å pause varianten og omdisponere budsjettet til Variant A
                  som ligger på CPA 580 kr.
                </p>
                <div className="flex items-center gap-2 mt-3">
                  <button className="text-[12px] px-3 py-1.5 font-medium text-stone-900" style={{ backgroundColor: GOLD }}>
                    Utfør tiltak
                  </button>
                  <button className="text-[12px] px-3 py-1.5 border border-stone-700 text-stone-200 hover:bg-stone-800">
                    Se full analyse
                  </button>
                  <button className="text-[12px] px-3 py-1.5 text-stone-400 hover:text-stone-200">
                    Utsett
                  </button>
                  <div className="ml-auto flex items-center gap-1.5 text-[11px] text-stone-400">
                    <span>+ 4 forslag til</span>
                    <ChevronRight className="w-3 h-3" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* LAG 2: INNSIKT — 4 seksjoner                                  */}
        {/* ============================================================== */}
        <div>
          <div className="flex items-baseline justify-between mb-2.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: GOLD }}>
                Lag 2
              </span>
              <span className="text-[10px] uppercase tracking-wider text-stone-400">Innsikt — fire faste paneler med drill-down</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">

            {/* SALG */}
            <SectionCard
              title="Salg"
              subtitle="Omsetning, marginer, segmenter, refusjoner"
              drillLabel="Salgs-rapport"
              severity="good"
            >
              <div className="px-4 py-3 border-b border-stone-100">
                <div className="text-[11px] text-stone-500 mb-2 font-medium">Omsetning per kanal · 30 d</div>
                {[
                  { name: "Direkte", revenue: 982400, share: 34, color: "#1c1917" },
                  { name: "Organisk søk", revenue: 712000, share: 25, color: GOLD },
                  { name: "Meta Ads", revenue: 538900, share: 19, color: "#3b82f6" },
                  { name: "Google Ads", revenue: 397020, share: 14, color: "#10b981" },
                  { name: "E-post / nyhetsbrev", revenue: 217000, share: 8, color: "#a855f7" },
                ].map((row) => (
                  <a href="#" key={row.name} className="block group py-1.5">
                    <div className="flex items-center justify-between text-[12px] mb-1">
                      <span className="text-stone-800 group-hover:text-stone-900 font-medium flex items-center gap-1.5">
                        <span className="w-2 h-2" style={{ backgroundColor: row.color }} />
                        {row.name}
                      </span>
                      <span className="text-stone-600 tabular-nums">
                        {row.revenue.toLocaleString("nb-NO")} kr
                        <span className="text-stone-400 ml-2">{row.share} %</span>
                      </span>
                    </div>
                    <div className="h-1 bg-stone-100">
                      <div className="h-full" style={{ width: `${row.share * 2.5}%`, backgroundColor: row.color, opacity: 0.85 }} />
                    </div>
                  </a>
                ))}
              </div>
              <div className="px-4 py-3 border-b border-stone-100">
                <div className="text-[11px] text-stone-500 mb-2 font-medium">Topp segmenter (RFM)</div>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  {[
                    { label: "Champions", value: "412 kunder", contrib: "47 %" },
                    { label: "Loyal", value: "238 kunder", contrib: "23 %" },
                    { label: "At Risk", value: "94 kunder", contrib: "↓ 12 %" },
                  ].map((s) => (
                    <a href="#" key={s.label} className="block bg-stone-50 hover:bg-stone-100 px-2 py-1.5 transition-colors">
                      <div className="text-stone-900 font-medium">{s.label}</div>
                      <div className="text-stone-600 mt-0.5">{s.value}</div>
                      <div className="text-stone-500 text-[10px] mt-0.5">Bidrag: {s.contrib}</div>
                    </a>
                  ))}
                </div>
              </div>
              <ActionCard
                text="At Risk-segmentet vokste +18 % siste 14 dager. Foreslår vinn-tilbake-kampanje med −15 % rabatt."
                actions={[{ label: "Lag kampanje", primary: true }, { label: "Se kunder" }]}
                kind="info"
              />
            </SectionCard>

            {/* MARKEDSFØRING */}
            <SectionCard
              title="Markedsføring"
              subtitle="Aktive kampanjer, attribusjon, kanal-CPA"
              drillLabel="KampanjeHub"
              severity="alert"
            >
              <div className="px-4 py-3 border-b border-stone-100">
                <div className="flex items-center justify-between text-[11px] text-stone-500 mb-2 font-medium">
                  <span>Aktive kampanjer (4)</span>
                  <span>ROAS · Spend · Status</span>
                </div>
                {[
                  { name: "Sommer-2026 · Var A", spend: "12 400", roas: 4.2, status: "good", days: "7 d igjen" },
                  { name: "Sommer-2026 · Var B", spend: "18 900", roas: 0.9, status: "alert", days: "84 % brukt — 3 d" },
                  { name: "Påske-retargeting", spend: "6 200", roas: 3.1, status: "good", days: "Pågår" },
                  { name: "Black Week-teaser", spend: "2 100", roas: 5.8, status: "good", days: "Planlagt" },
                ].map((c) => (
                  <a href="#" key={c.name} className="block group py-1.5 px-2 -mx-2 hover:bg-stone-50">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-stone-800 font-medium truncate flex-1">{c.name}</span>
                      <span className={`tabular-nums ml-2 font-semibold ${c.status === "alert" ? "text-red-700" : "text-green-700"}`}>
                        {c.roas.toFixed(1)}×
                      </span>
                      <span className="tabular-nums ml-3 text-stone-600 w-16 text-right">{c.spend} kr</span>
                      <span className={`ml-3 text-[10px] uppercase tracking-wider font-medium px-1.5 py-0.5 ${
                        c.status === "alert" ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"
                      }`}>
                        {c.status === "alert" ? "Brenner" : "OK"}
                      </span>
                    </div>
                    <div className="text-[10px] text-stone-500 mt-0.5">{c.days}</div>
                  </a>
                ))}
              </div>
              <div className="px-4 py-3 border-b border-stone-100">
                <div className="text-[11px] text-stone-500 mb-2 font-medium">CPA per kanal</div>
                <div className="grid grid-cols-4 gap-2 text-[11px]">
                  {[
                    { ch: "Meta", cpa: "1 240", color: "text-red-700" },
                    { ch: "Google", cpa: "680", color: "text-green-700" },
                    { ch: "TikTok", cpa: "920", color: "text-amber-700" },
                    { ch: "E-post", cpa: "120", color: "text-green-700" },
                  ].map((k) => (
                    <a href="#" key={k.ch} className="block hover:bg-stone-50 px-2 py-1.5 transition-colors">
                      <div className="text-stone-500 text-[10px] uppercase tracking-wider">{k.ch}</div>
                      <div className={`font-semibold ${k.color}`}>{k.cpa} kr</div>
                    </a>
                  ))}
                </div>
              </div>
              <ActionCard
                text="Sommer-2026 Variant B er 84 % gjennom budsjettet med 3 dager igjen. Ønsker du å pause, øke spend, eller la den gå tom?"
                actions={[
                  { label: "Pause variant B", primary: true },
                  { label: "Øk spend" },
                  { label: "La gå tom" },
                ]}
                kind="warn"
              />
            </SectionCard>

            {/* INNHOLD & SEO/LLM */}
            <SectionCard
              title="Innhold & SEO/LLM"
              subtitle="Topp-artikler, søk-rangering, AI-synlighet"
              drillLabel="ArticleHub"
              severity="warn"
            >
              <div className="px-4 py-3 border-b border-stone-100">
                <div className="flex items-center justify-between text-[11px] text-stone-500 mb-2 font-medium">
                  <span>Topp 5 artikler · etter omsetning</span>
                  <span>Visn. · Konv. · kr</span>
                </div>
                {[
                  { title: "Slik velger du riktig solkrem for badekar", views: "8 240", conv: "4.1 %", rev: "182 400" },
                  { title: "Ny boblebad-kolleksjon — kjøpsguide", views: "5 920", conv: "5.8 %", rev: "168 200" },
                  { title: "Vedlikehold av utebadestamp", views: "12 100", conv: "1.2 %", rev: "94 800" },
                  { title: "5 myter om infrarød badstue", views: "9 480", conv: "0.0 %", rev: "0", warn: true },
                  { title: "Sammenligning: badekar 2026", views: "4 800", conv: "3.2 %", rev: "76 400" },
                ].map((a) => (
                  <a href="#" key={a.title} className="block group py-1.5 hover:bg-stone-50 px-2 -mx-2">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-stone-800 truncate flex-1 mr-2">{a.title}</span>
                      <span className="tabular-nums text-stone-500 text-[11px] w-14 text-right">{a.views}</span>
                      <span className={`tabular-nums text-[11px] w-12 text-right ${a.warn ? "text-red-700 font-semibold" : "text-stone-600"}`}>
                        {a.conv}
                      </span>
                      <span className="tabular-nums text-[11px] w-16 text-right font-medium text-stone-900">{a.rev}</span>
                    </div>
                  </a>
                ))}
              </div>
              <div className="px-4 py-3 border-b border-stone-100 grid grid-cols-3 gap-2">
                {[
                  { lbl: "AI-synlighet (LLM)", val: "62 %", delta: "−8 pp", warn: true },
                  { lbl: "Indeksert (Google)", val: "418 / 432", delta: "97 %", warn: false },
                  { lbl: "Snitt SEO-score", val: "78", delta: "+3", warn: false },
                ].map((m) => (
                  <a href="#" key={m.lbl} className="block hover:bg-stone-50 px-2 py-1.5 transition-colors">
                    <div className="text-stone-500 text-[10px] uppercase tracking-wider">{m.lbl}</div>
                    <div className="text-stone-900 font-semibold">{m.val}</div>
                    <div className={`text-[10px] ${m.warn ? "text-red-700" : "text-green-700"}`}>{m.delta}</div>
                  </a>
                ))}
              </div>
              <ActionCard
                text="«5 myter om infrarød badstue» har høy trafikk men 0 konvertering. Foreslår å legge til CTA-widget — vil du generere et utkast?"
                actions={[{ label: "Generer utkast", primary: true }, { label: "Se artikkel" }]}
                kind="info"
              />
            </SectionCard>

            {/* DRIFT & AUTOMATISERING */}
            <SectionCard
              title="Drift & automatisering"
              subtitle="Kjøringer, godkjenninger, planlagt arbeid"
              drillLabel="Autopilot"
              severity="warn"
            >
              <div className="px-4 py-3 border-b border-stone-100">
                <div className="flex items-center justify-between text-[11px] text-stone-500 mb-2 font-medium">
                  <span>Siste kjøringer (5)</span>
                  <span>Status · kost · kvalitet</span>
                </div>
                {[
                  { kw: "boblebad-pris-2026", mode: "single", status: "ok", cost: "2.40 kr", quality: 92 },
                  { kw: "infrarød-badstue", mode: "weekly", status: "ok", cost: "12.80 kr", quality: 88 },
                  { kw: "utebadestamp-vedlikehold", mode: "single", status: "warn", cost: "4.20 kr", quality: 71 },
                  { kw: "Sommer-kampanje", mode: "campaign", status: "ok", cost: "38.10 kr", quality: 90 },
                  { kw: "badekar-sammenligning", mode: "single", status: "fail", cost: "0.80 kr", quality: 0 },
                ].map((r, i) => (
                  <a href="#" key={i} className="block group py-1.5 px-2 -mx-2 hover:bg-stone-50">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-stone-800 truncate flex-1 flex items-center gap-1.5">
                        {r.status === "ok" && <CheckCircle2 className="w-3 h-3 text-green-600" />}
                        {r.status === "warn" && <AlertTriangle className="w-3 h-3 text-amber-600" />}
                        {r.status === "fail" && <AlertTriangle className="w-3 h-3 text-red-600" />}
                        {r.kw}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-stone-400 ml-2 font-medium w-14 text-right">
                        {r.mode}
                      </span>
                      <span className="tabular-nums text-stone-600 text-[11px] w-14 text-right">{r.cost}</span>
                      <span className={`tabular-nums text-[11px] w-10 text-right font-semibold ${
                        r.quality === 0 ? "text-stone-400" : r.quality > 85 ? "text-green-700" : "text-amber-700"
                      }`}>
                        {r.quality === 0 ? "—" : r.quality}
                      </span>
                    </div>
                  </a>
                ))}
              </div>
              <div className="px-4 py-3 border-b border-stone-100">
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  {[
                    { lbl: "Venter godkj.", val: "5", icon: Clock, color: "text-amber-700 bg-amber-50" },
                    { lbl: "Planlagt i dag", val: "3", icon: Calendar, color: "text-stone-700 bg-stone-50" },
                    { lbl: "Scheduler-status", val: "OK", icon: CheckCircle2, color: "text-green-700 bg-green-50" },
                  ].map((s) => (
                    <a href="#" key={s.lbl} className={`block ${s.color} px-2 py-1.5 transition-opacity hover:opacity-80`}>
                      <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider opacity-80">
                        <s.icon className="w-3 h-3" />
                        {s.lbl}
                      </div>
                      <div className="font-semibold mt-0.5">{s.val}</div>
                    </a>
                  ))}
                </div>
              </div>
              <ActionCard
                text="Cluster «oppussing» har 1 pillar og 8 spokes — pillar-artikkelen er fra 2024 og bør oppdateres."
                actions={[{ label: "Foreslå oppdatering", primary: true }, { label: "Se cluster" }]}
                kind="info"
              />
            </SectionCard>

          </div>
        </div>

        {/* ============================================================== */}
        {/* LAG 3: TILTAK — full liste                                    */}
        {/* ============================================================== */}
        <div>
          <div className="flex items-baseline justify-between mb-2.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: GOLD }}>
                Lag 3
              </span>
              <span className="text-[10px] uppercase tracking-wider text-stone-400">Tiltak — full liste fra Insights-motoren (8 nye)</span>
            </div>
            <a href="#" className="text-[11px] text-stone-600 hover:text-stone-900 flex items-center gap-1">
              AI-minne · læringslogg <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="bg-white border border-stone-200">
            <div className="grid grid-cols-12 gap-px bg-stone-200">
              {[
                { cat: "Salg", sev: "warn", title: "At Risk-segment vokser raskt", expl: "+18 % siste 14 d — 94 kunder. Vinn-tilbake foreslått.", action: "Lag kampanje" },
                { cat: "Markedsføring", sev: "alert", title: "Variant B brenner budsjett", expl: "ROAS 0.9× på Sommer-2026. CPA 1 240 vs mål 700.", action: "Pause variant" },
                { cat: "Innhold", sev: "info", title: "Pillar-artikkel utdatert", expl: "Cluster «oppussing» — pillar fra 2024, 8 spokes nyere.", action: "Oppdater" },
                { cat: "SEO/LLM", sev: "warn", title: "LLM-synlighet faller", expl: "−8 pp på citations. Konkurrent X tar plassen i ChatGPT-svar.", action: "Se forslag" },
                { cat: "Drift", sev: "warn", title: "Kjøring feilet", expl: "«badekar-sammenligning» — modell-tidsavbrudd. Kan reprøves.", action: "Reprøv" },
                { cat: "Kost", sev: "info", title: "Kost per artikkel +12 %", expl: "Snittkost steg fra 4.10 til 4.60 kr — primært Bilde-AI Pro-bruk.", action: "Se sammenheng" },
              ].map((s, i) => (
                <div key={i} className="col-span-6 bg-white p-3 hover:bg-stone-50 cursor-pointer transition-colors">
                  <div className="flex items-start gap-3">
                    <div className={`w-1 h-full self-stretch min-h-[40px] ${
                      s.sev === "alert" ? "bg-red-500" : s.sev === "warn" ? "bg-amber-500" : "bg-stone-300"
                    }`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[10px] uppercase tracking-wider text-stone-500 font-medium">{s.cat}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 uppercase tracking-wider font-medium ${
                          s.sev === "alert" ? "bg-red-100 text-red-800" :
                          s.sev === "warn" ? "bg-amber-100 text-amber-800" :
                          "bg-stone-100 text-stone-700"
                        }`}>
                          {s.sev === "alert" ? "Kritisk" : s.sev === "warn" ? "Følg" : "Info"}
                        </span>
                      </div>
                      <h4 className="text-[13px] font-semibold text-stone-900">{s.title}</h4>
                      <p className="text-[11px] text-stone-600 mt-0.5 leading-snug">{s.expl}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <button className="text-[11px] px-2.5 py-1 bg-stone-900 text-white hover:bg-stone-800">
                          {s.action}
                        </button>
                        <button className="text-[11px] px-2 py-1 text-stone-500 hover:text-stone-900">
                          Utsett
                        </button>
                        <button className="text-[11px] px-2 py-1 text-stone-500 hover:text-stone-900">
                          Avvis
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="px-4 py-2.5 bg-stone-50 border-t border-stone-200 flex items-center justify-between">
              <span className="text-[11px] text-stone-500">
                Insights-motoren har generert 47 forslag siste 30 d. 32 utført, 9 avvist, 6 venter.
              </span>
              <a href="#" className="text-[11px] text-stone-700 hover:text-stone-900 font-medium flex items-center gap-1">
                Se alle <ChevronRight className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>

      </div>

      {/* === FOOTER === */}
      <footer className="px-6 py-4 border-t border-stone-200 bg-white text-[11px] text-stone-500 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <FileText className="w-3 h-3" />
          <span>Dashboard v2 · Salgs-sentrert kommandobro</span>
        </div>
        <div className="flex items-center gap-3">
          <span>WooCommerce: <span className="text-green-700">●</span> sync OK</span>
          <span>Scheduler: <span className="text-green-700">●</span> kjører</span>
          <span>Insights-motor: <span className="text-green-700">●</span> aktiv (siste kjøring 09:14)</span>
        </div>
      </footer>
    </div>
  );
}
