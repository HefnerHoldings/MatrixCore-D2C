import { ACCENTS, NavSection, NerveShell } from "./_shell";

const accent = ACCENTS.blue;

const HUB_COLOR = {
  nettbutikk: "#2563EB",
  innhold:    "#7C3AED",
  marked:     "#DB2777",
  koblinger:  "#059669",
};

const nav: NavSection[] = [
  {
    label: "MATRIXCORE",
    items: [
      { id: "start", label: "Start", icon: <span>⌂</span>, active: true, dot: true },
      { id: "global-sok", label: "Global søk", icon: <span>⌕</span> },
      { id: "varsler", label: "Varsler", icon: <span>◔</span>, badge: 7 },
    ],
  },
  {
    label: "HUBS",
    items: [
      { id: "hub-nett", label: "Nettbutikk", icon: <span>$</span>, badge: "24" },
      { id: "hub-innhold", label: "Innhold & SEO", icon: <span>✎</span>, badge: "3" },
      { id: "hub-marked", label: "Markedsføring", icon: <span>◎</span> },
      { id: "hub-kobl", label: "Koblinger", icon: <span>⊕</span>, badge: "8" },
    ],
  },
  {
    label: "VERKTØY",
    items: [
      { id: "ai", label: "AI-assistent", icon: <span>◇</span> },
      { id: "rapport", label: "Rapport-bygger", icon: <span>≡</span> },
      { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12" },
    ],
  },
  {
    label: "ADMIN",
    items: [
      { id: "team", label: "Team & roller", icon: <span>◉</span> },
      { id: "innst", label: "Innstillinger", icon: <span>⚙</span> },
    ],
  },
];

/* ─── Lokale komponenter ─────────────────────────────────────────────── */

function LayerLabel({ n, title }: { n: string; title: string }) {
  return (
    <div className="flex items-center gap-2 mb-2.5">
      <span
        className="text-[10px] font-mono font-bold tracking-[0.2em] px-1.5 py-0.5 rounded"
        style={{ background: `${accent.hex}1a`, color: accent.hex, boxShadow: `inset 0 0 0 1px ${accent.hex}33` }}
      >
        {n}
      </span>
      <span className="text-[10px] font-mono tracking-[0.18em] uppercase text-slate-500 font-semibold">
        {title}
      </span>
    </div>
  );
}

function DualLineChart() {
  // Aggregert omsetning per dag på tvers av alle hubs, 30 dager.
  const actual = [
    920, 880, 1020, 970, 1080, 1180, 1140, 980, 1060, 1230, 1410, 1370,
    1480, 1620, 1570, 1690, 1810, 1750, 1900, 2020, 1940, 2080, 2210, 2150,
    1880, 1740, 1820, 1960, 2180, 2330,
  ];
  const prior = [
    700, 800, 760, 840, 900, 960, 1000, 940, 1040, 1100, 1160, 1200,
    1240, 1300, 1360, 1400, 1440, 1500, 1460, 1560, 1600, 1660, 1700, 1760,
    1720, 1680, 1740, 1800, 1840, 1900,
  ];
  const w = 760, h = 220, pad = 28;
  const target = 2000;
  const maxY = 2500;
  const xStep = (w - pad * 2) / (actual.length - 1);
  const toPath = (vals: number[]) =>
    (vals ?? []).map((v, i) => `${i === 0 ? "M" : "L"} ${pad + i * xStep} ${h - pad - (v / maxY) * (h - pad * 2)}`).join(" ");
  const areaPath = toPath(actual) + ` L ${pad + (actual.length - 1) * xStep} ${h - pad} L ${pad} ${h - pad} Z`;
  const targetY = h - pad - (target / maxY) * (h - pad * 2);
  const lastIdx = actual.length - 1;
  const lastX = pad + lastIdx * xStep;
  const lastY = h - pad - (actual[lastIdx] / maxY) * (h - pad * 2);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full">
      <defs>
        <linearGradient id="mck-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent.hex} stopOpacity="0.18" />
          <stop offset="100%" stopColor={accent.hex} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1={pad} x2={w - pad} y1={pad + ((h - pad * 2) / 4) * i} y2={pad + ((h - pad * 2) / 4) * i} stroke="#e2e8f0" strokeWidth={1} />
      ))}
      <path d={areaPath} fill="url(#mck-area)" />
      <path d={toPath(prior)} fill="none" stroke="#94a3b8" strokeWidth={1.4} strokeDasharray="4 3" />
      <line x1={pad} x2={w - pad} y1={targetY} y2={targetY} stroke="#16a34a" strokeWidth={1.4} strokeDasharray="2 4" />
      <text x={w - pad - 6} y={targetY - 5} fontSize="10" fill="#16a34a" textAnchor="end" fontWeight="600">Mål 2,0M kr/dag</text>
      <path d={toPath(actual)} fill="none" stroke="#0f172a" strokeWidth={2.2} />
      <circle cx={lastX} cy={lastY} r={11} fill={accent.hex} fillOpacity={0.2} />
      <circle cx={lastX} cy={lastY} r={5} fill="#0f172a" />
      <g transform={`translate(${pad}, ${h - 6})`}>
        <line x1={0} x2={14} y1={-2} y2={-2} stroke="#0f172a" strokeWidth={2.2} />
        <text x={18} y={1} fontSize="10" fill="#475569">Faktisk · 4 hubs samlet</text>
        <line x1={150} x2={164} y1={-2} y2={-2} stroke="#94a3b8" strokeWidth={1.4} strokeDasharray="4 3" />
        <text x={168} y={1} fontSize="10" fill="#475569">I fjor</text>
      </g>
    </svg>
  );
}

function MiniSpark({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values, 1);
  const w = 4, gap = 2, h = 26;
  return (
    <svg width={(w + gap) * values.length} height={h}>
      {(values ?? []).map((v, i) => {
        const bh = (v / max) * h;
        return <rect key={i} x={i * (w + gap)} y={h - bh} width={w} height={bh} fill={color} opacity={0.85} />;
      })}
    </svg>
  );
}

function MiniKpi({
  label, value, sub, delta, deltaTone, drillTo, spark,
}: {
  label: string; value: string; sub: string; delta: string; deltaTone: "up" | "down" | "neutral";
  drillTo: string; spark: number[];
}) {
  const toneColor = deltaTone === "up" ? "#059669" : deltaTone === "down" ? "#e11d48" : "#64748b";
  const arrow = deltaTone === "up" ? "↗" : deltaTone === "down" ? "↘" : "→";
  return (
    <button className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors border-b border-slate-100 last:border-b-0 group">
      <div className="flex items-start justify-between mb-1">
        <span className="text-[10px] uppercase tracking-[0.15em] text-slate-500 font-semibold">{label}</span>
        <span className="text-slate-300 text-[11px] group-hover:text-slate-600 transition">›</span>
      </div>
      <div className="flex items-end justify-between">
        <div>
          <div className="text-xl font-semibold text-slate-900 leading-none tabular-nums">{value}</div>
          <div className="text-[10px] text-slate-500 mt-1">{sub}</div>
          <div className="text-[10px] mt-1 flex items-center gap-1.5" style={{ color: toneColor }}>
            <span>{arrow} {delta}</span>
            <span className="text-slate-300">→ {drillTo}</span>
          </div>
        </div>
        <MiniSpark values={spark} color={toneColor} />
      </div>
    </button>
  );
}

function DriftChip({ count, label, drillTo, severity, icon }: {
  count: string; label: string; drillTo: string; severity: "info" | "warn" | "alert" | "ok"; icon: string;
}) {
  const styles = {
    info:  { border: "#cbd5e1", bg: "#ffffff",  text: "#334155" },
    warn:  { border: "#fcd34d", bg: "#fffbeb", text: "#92400e" },
    alert: { border: "#fca5a5", bg: "#fef2f2", text: "#991b1b" },
    ok:    { border: "#86efac", bg: "#f0fdf4", text: "#166534" },
  }[severity];
  return (
    <button
      className="flex items-center gap-2.5 px-3 py-2.5 rounded-md border text-left transition hover:opacity-90 group w-full"
      style={{ borderColor: styles.border, background: styles.bg, color: styles.text }}
    >
      <span className="text-base shrink-0" aria-hidden="true">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-[12.5px] font-semibold leading-tight">{count}</span>
        <span className="block text-[10.5px] opacity-80 leading-tight mt-0.5">{label} → {drillTo}</span>
      </span>
      <span className="text-[12px] opacity-40 group-hover:opacity-100 transition shrink-0">›</span>
    </button>
  );
}

function HubPerspective({ hub, name, color, k1, k2, spark, healthLabel, healthTone, openTasks }: {
  hub: string; name: string; color: string;
  k1: { label: string; value: string; sub: string };
  k2: { label: string; value: string; sub: string };
  spark: number[];
  healthLabel: string; healthTone: "ok" | "warn" | "alert";
  openTasks: number;
}) {
  const healthColor = healthTone === "ok" ? "#059669" : healthTone === "warn" ? "#d97706" : "#dc2626";
  const healthBg    = healthTone === "ok" ? "#ecfdf5" : healthTone === "warn" ? "#fffbeb" : "#fef2f2";
  return (
    <button className="bg-white rounded-lg border border-slate-200 text-left hover:shadow-md transition group overflow-hidden relative">
      <div aria-hidden className="absolute -top-12 -right-8 w-32 h-32 rounded-full opacity-10 blur-2xl pointer-events-none" style={{ background: color }} />
      <div className="absolute left-0 top-0 bottom-0 w-1" style={{ background: color }} />
      <div className="px-4 pt-3.5 pb-3 flex items-start justify-between">
        <div>
          <div className="text-[9px] tracking-[0.2em] uppercase font-mono font-semibold" style={{ color }}>HUB</div>
          <div className="text-[14px] font-semibold text-slate-900 leading-tight">{name}</div>
        </div>
        <div className="w-7 h-7 rounded-md grid place-items-center text-slate-400 group-hover:text-slate-700 transition" style={{ background: `${color}10` }}>›</div>
      </div>
      <div className="px-4 pb-3 grid grid-cols-2 gap-3">
        {[k1, k2].map((k, i) => (
          <div key={i}>
            <div className="text-[9px] tracking-[0.15em] uppercase text-slate-500 font-medium">{k.label}</div>
            <div className="text-[17px] font-semibold text-slate-900 tabular-nums leading-none mt-0.5">{k.value}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">{k.sub}</div>
          </div>
        ))}
      </div>
      <div className="px-4 pb-3">
        <MiniSpark values={spark} color={color} />
      </div>
      <div className="px-4 py-2.5 border-t border-slate-100 flex items-center justify-between text-[10.5px]">
        <span className="px-1.5 py-0.5 rounded font-medium" style={{ background: healthBg, color: healthColor }}>● {healthLabel}</span>
        <span className="text-slate-500"><span className="font-semibold text-slate-800 tabular-nums">{openTasks}</span> åpne tiltak</span>
      </div>
    </button>
  );
}

function ActionCard({ category, hubColor, severity, title, why, expected, primary, hub }: {
  category: string; hubColor: string; severity: "kritisk" | "følg" | "info";
  title: string; why: string; expected: string; primary: string; hub: string;
}) {
  const sev = {
    kritisk: { bar: "#dc2626", chip: "bg-rose-100 text-rose-800",   label: "Kritisk" },
    følg:    { bar: "#f59e0b", chip: "bg-amber-100 text-amber-800", label: "Følg" },
    info:    { bar: "#94a3b8", chip: "bg-slate-200 text-slate-700", label: "Info" },
  }[severity];
  return (
    <div className="bg-white border border-slate-200 rounded-md p-3 flex items-start gap-3 hover:shadow-sm transition">
      <div className="w-1 self-stretch rounded-full shrink-0" style={{ background: sev.bar, minHeight: 50 }} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-[9px] uppercase tracking-[0.15em] font-bold px-1.5 py-0.5 rounded" style={{ background: `${hubColor}18`, color: hubColor }}>{category}</span>
          <span className={`text-[9px] uppercase tracking-[0.15em] font-bold px-1.5 py-0.5 rounded ${sev.chip}`}>{sev.label}</span>
          <span className="text-[9px] text-slate-400 font-mono ml-auto">→ {hub}-hub</span>
        </div>
        <h4 className="text-[13px] font-semibold text-slate-900 leading-tight">{title}</h4>
        <p className="text-[11px] text-slate-600 mt-1 leading-snug">{why}</p>
        <p className="text-[10.5px] text-slate-500 mt-1 italic">Forventet: {expected}</p>
        <div className="flex items-center gap-1.5 mt-2.5">
          <button className="text-[11px] px-2.5 py-1 bg-slate-900 text-white hover:bg-slate-800 rounded">{primary}</button>
          <button className="text-[10.5px] px-2 py-1 text-slate-500 hover:text-slate-900">Utsett</button>
          <button className="text-[10.5px] px-2 py-1 text-slate-500 hover:text-slate-900">Avvis</button>
        </div>
      </div>
    </div>
  );
}

/* ─── Data ──────────────────────────────────────────────────────────── */

const miniKpis = [
  { label: "OMSETNING I DAG",    value: "2,33M kr", sub: "alle 4 hubs",          delta: "+18% vs i fjor",     tone: "up"   as const, drillTo: "Salgs-rapport",  spark: [5,6,4,7,6,8,7,9,8,10,9,12] },
  { label: "AKTIVE AI-KJØRINGER", value: "47",       sub: "innhold + grafikker",    delta: "+22% denne uken",   tone: "up"   as const, drillTo: "AI-logg",        spark: [3,4,3,5,4,6,5,7,6,8,7,9] },
  { label: "SPEND I DAG",        value: "12,8k",    sub: "av 50k dagsbudsjett",   delta: "ROAS 4,2× snitt",   tone: "neutral" as const, drillTo: "Kampanje-hub",  spark: [4,5,4,6,5,7,6,8,7,8,9,10] },
  { label: "KOBLING-HELSE",      value: "7 / 8",    sub: "én synk henger",        delta: "1 advarsel",        tone: "down" as const, drillTo: "Koblinger-hub",  spark: [8,8,8,8,7,8,7,8,7,7,8,7] },
];

const drift = [
  { count: "5 godkjenninger", label: "venter", drillTo: "Vurderings-kø",  severity: "warn"  as const, icon: "◷" },
  { count: "1 kampanje",      label: "brenner budsjett", drillTo: "Kampanje-hub", severity: "alert" as const, icon: "!" },
  { count: "1 kobling",       label: "henger", drillTo: "Koblinger-hub",  severity: "warn"  as const, icon: "⊕" },
  { count: "LLM-synlighet −8%", label: "siste 7 d", drillTo: "SEO/LLM",   severity: "warn"  as const, icon: "◇" },
];

const hubData = [
  {
    hub: "nettbutikk", name: "Nettbutikk", color: HUB_COLOR.nettbutikk,
    k1: { label: "OMSETNING I DAG", value: "485k", sub: "NOK · 24 ordre" },
    k2: { label: "AOV", value: "7 654 kr", sub: "+4,2% vs i fjor" },
    spark: [40, 52, 48, 60, 55, 68, 72, 70, 78, 82, 88, 95],
    healthLabel: "100% oppetid", healthTone: "ok" as const, openTasks: 3,
  },
  {
    hub: "innhold", name: "Innhold & SEO", color: HUB_COLOR.innhold,
    k1: { label: "PUBLISERT DENNE UKA", value: "18", sub: "art. + 32 grafikker" },
    k2: { label: "I VURDERINGS-KØ", value: "7", sub: "AI-utkast · 24t SLA" },
    spark: [12, 14, 11, 16, 18, 22, 19, 24, 28, 26, 30, 32],
    healthLabel: "100% oppetid", healthTone: "ok" as const, openTasks: 2,
  },
  {
    hub: "marked", name: "Markedsføring", color: HUB_COLOR.marked,
    k1: { label: "AKTIVE KAMPANJER", value: "14", sub: "Meta · Google · TikTok" },
    k2: { label: "SPEND I DAG", value: "12,8k", sub: "ROAS 4,2× snitt" },
    spark: [3.1, 3.4, 3.2, 3.6, 3.8, 4.0, 4.2, 4.1, 4.3, 4.5, 4.4, 4.6],
    healthLabel: "1 brenner", healthTone: "alert" as const, openTasks: 4,
  },
  {
    hub: "koblinger", name: "Koblinger", color: HUB_COLOR.koblinger,
    k1: { label: "AKTIVE KOBLINGER", value: "7 / 8", sub: "1 synk henger" },
    k2: { label: "HENDELSER SISTE TIME", value: "1 248", sub: "+12% vs snitt" },
    spark: [8, 9, 10, 11, 9, 11, 12, 11, 12, 11, 12, 13],
    healthLabel: "1 advarsel", healthTone: "warn" as const, openTasks: 1,
  },
];

const actions = [
  { category: "Marked",     hubColor: HUB_COLOR.marked,     severity: "kritisk" as const, title: "Sommer-2026 Var B brenner budsjett", why: "ROAS 0,9× — CPA 1 240 kr vs mål 700 kr. 84% av budsjettet brukt med 3 dager igjen.", expected: "Spar 6 800 kr · flytt til Var A (CPA 580 kr)", primary: "Pause Var B", hub: "Marked" },
  { category: "Koblinger",  hubColor: HUB_COLOR.koblinger,  severity: "kritisk" as const, title: "Klarna-shop synk henger — 8 ordre venter", why: "Webhook svarer ikke siden 18:42. Ordre er kjøpt og betalt, men ikke registrert i lager.", expected: "Reaktiver synk · 8 ordre flyttes på 30 sek", primary: "Reaktiver synk", hub: "Koblinger" },
  { category: "Nettbutikk", hubColor: HUB_COLOR.nettbutikk, severity: "kritisk" as const, title: "Solkrem SPF50 går tom på 36 timer", why: "Salgs-tempo siste 7 d gir tomt lager fredag 17:00. Auto-bestilling klar med samme leverandør.", expected: "Bestill 240 enh · ETA mandag", primary: "Bekreft bestilling", hub: "Nettbutikk" },
  { category: "Innhold",    hubColor: HUB_COLOR.innhold,    severity: "følg"    as const, title: "TikTok «Bronze Glow» har 5,8× ROAS — øk budsjett", why: "3 nye grafikker klar i Innhold-hub. Estimert +12k inntekt ved +50% i annonse-bruk.", expected: "+12 000 kr inntekt · ROAS holder ≥ 4×", primary: "Øk budsjett 50%", hub: "Marked" },
  { category: "Innhold",    hubColor: HUB_COLOR.innhold,    severity: "følg"    as const, title: "LLM-synlighet faller −8 pp", why: "Konkurrent X overtar plassen i ChatGPT-svar for «boblebad pris 2026». Pillar fra 2024.", expected: "Generer oppdatert pillar · 1 d", primary: "Foreslå oppdatering", hub: "Innhold" },
  { category: "Drift",      hubColor: "#64748b",            severity: "info"    as const, title: "5 godkjenninger venter på deg", why: "Tre AI-utkast (Innhold), én kampanje-publisering (Marked), én ny landingsside (Koblinger).", expected: "Snitt-godkjenningstid: 2 min", primary: "Åpne kø", hub: "MatrixCore" },
];

const periods = ["I dag", "7 d", "30 d", "90 d", "Egendefinert"];

export default function MatrixCoreStartV2() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Start"]}
      pageTitle="God kveld, Silje"
      pageSubtitle="Status fra alle 4 hubs — sanntid"
      nav={nav}
      accent={accent}
      liveLabel="ALLE HUBS LIVE"
      headerActions={
        <>
          <div className="flex items-center gap-1 mr-1">
            {(periods ?? []).map((p, i) => (
              <button
                key={p}
                className={`text-[11px] px-2.5 py-1.5 rounded transition-colors ${
                  i === 2 ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <div className="w-px h-5 bg-slate-200 mx-1" />
          <button className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider">⌘K AI-ASSISTENT</button>
          <button className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded-md hover:bg-slate-800 font-mono tracking-wider">+ NY KILDE</button>
        </>
      }
    >
      {/* ════════════════════════════════════════════════════════════════ */}
      {/* LAG 1 — TVERS-PULS                                              */}
      {/* ════════════════════════════════════════════════════════════════ */}
      <div>
        <LayerLabel n="LAG 1" title="Tvers-puls — står det bra til akkurat nå?" />

        {/* Stor graf + 4 mini-KPI */}
        <div className="grid grid-cols-12 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden">
          <div className="col-span-8 bg-white p-4">
            <div className="flex items-start justify-between mb-3">
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <h2 className="text-sm font-semibold text-slate-900">Omsetning på tvers — alle hubs samlet</h2>
                  <span className="text-[10px] px-1.5 py-0.5 bg-emerald-100 text-emerald-800 uppercase tracking-wider font-semibold rounded">
                    +18% vs i fjor
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">Aggregert per dag · 30 dager · sammenlignet med fjoråret</p>
              </div>
              <div className="text-right">
                <div className="text-2xl font-semibold text-slate-900 leading-none tabular-nums">2 847 320 kr</div>
                <div className="text-[11px] text-slate-500 mt-1">372 ordre · snitt 7 654 kr</div>
              </div>
            </div>
            <div className="h-[220px]">
              <DualLineChart />
            </div>
          </div>
          <div className="col-span-4 bg-white">
            {(miniKpis ?? []).map((k, i) => (
              <MiniKpi
                key={i}
                label={k.label}
                value={k.value}
                sub={k.sub}
                delta={k.delta}
                deltaTone={k.tone}
                drillTo={k.drillTo}
                spark={k.spark}
              />
            ))}
          </div>
        </div>

        {/* Drift-stripe — 4 chips */}
        <div className="mt-3 grid grid-cols-4 gap-2">
          {(drift ?? []).map((d, i) => (
            <DriftChip key={i} count={d.count} label={d.label} drillTo={d.drillTo} severity={d.severity} icon={d.icon} />
          ))}
        </div>

        {/* AI-puls — ÉN kritisk anbefaling */}
        <div
          className="mt-3 rounded-lg px-5 py-4 border-l-4 text-slate-100"
          style={{
            background: "linear-gradient(180deg, #0f172a 0%, #020617 100%)",
            borderLeftColor: accent.hex,
            boxShadow: `0 8px 24px -12px ${accent.hex}66`,
          }}
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-md grid place-items-center shrink-0" style={{ background: accent.hex, boxShadow: `0 0 12px ${accent.hex}88` }}>
              <span className="text-slate-900 font-bold text-base">◇</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: accent.hex }}>AI-puls — det viktigste akkurat nå</span>
                <span className="text-[9px] px-1.5 py-0.5 bg-rose-500/20 text-rose-300 uppercase tracking-wider font-semibold rounded">Kritisk</span>
                <span className="ml-auto text-[10px] text-slate-400 font-mono">+ 4 forslag i tiltaks-køen</span>
              </div>
              <p className="text-[14px] leading-snug text-slate-100">
                Kostnad per ordre steg <strong className="text-white">23%</strong> siste uke — hovedårsaken er
                Meta-kampanje <strong className="text-white">«Sommer-2026 · Var B»</strong> med CTR 0,6% og
                CPA 1 240 kr (mål: 700 kr). Foreslår å pause varianten og flytte budsjettet til Var A
                (CPA 580 kr) — <strong className="text-white">spar 6 800 kr i resten av perioden</strong>.
              </p>
              <div className="flex items-center gap-2 mt-3">
                <button className="text-[12px] px-3 py-1.5 font-semibold rounded text-slate-900" style={{ background: accent.hex }}>
                  Utfør tiltak
                </button>
                <button className="text-[12px] px-3 py-1.5 rounded border border-slate-700 text-slate-200 hover:bg-slate-800">
                  Se full analyse
                </button>
                <button className="text-[12px] px-3 py-1.5 rounded text-slate-400 hover:text-slate-200">Utsett</button>
                <button className="text-[12px] px-3 py-1.5 rounded text-slate-500 hover:text-slate-300 ml-auto">Avvis</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════ */}
      {/* LAG 2 — HUB-PERSPEKTIVER                                        */}
      {/* ════════════════════════════════════════════════════════════════ */}
      <div>
        <div className="flex items-baseline justify-between">
          <LayerLabel n="LAG 2" title="Hub-perspektiver — hvor må jeg gå for å forstå mer?" />
          <span className="text-[10px] text-slate-400 font-mono mb-2.5">KILDE · ALLE ▾</span>
        </div>
        <div className="grid grid-cols-4 gap-3">
          {(hubData ?? []).map((h) => (
            <HubPerspective
              key={h.hub}
              hub={h.hub}
              name={h.name}
              color={h.color}
              k1={h.k1}
              k2={h.k2}
              spark={h.spark}
              healthLabel={h.healthLabel}
              healthTone={h.healthTone}
              openTasks={h.openTasks}
            />
          ))}
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════ */}
      {/* LAG 3 — TVERS-TILTAKS-KØ                                        */}
      {/* ════════════════════════════════════════════════════════════════ */}
      <div>
        <div className="flex items-baseline justify-between">
          <LayerLabel n="LAG 3" title="Tvers-tiltaks-kø — hva må jeg faktisk gjøre i dag?" />
          <a href="#" className="text-[10.5px] text-slate-500 hover:text-slate-900 mb-2.5 font-mono tracking-wider">AI-MINNE · LÆRINGSLOGG ↗</a>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {(actions ?? []).map((a, i) => (
            <ActionCard key={i} {...a} />
          ))}
        </div>
        <div className="mt-3 px-4 py-2.5 bg-white border border-slate-200 rounded-md text-[11px] text-slate-600 flex items-center justify-between">
          <span>
            Insights-motoren har generert <strong className="text-slate-900">47 forslag</strong> siste 30 d ·
            <strong className="text-emerald-700"> 32 utført</strong> ·
            <strong className="text-slate-500"> 9 avvist</strong> ·
            <strong className="text-amber-700"> 6 venter</strong>
          </span>
          <a href="#" className="text-slate-700 hover:text-slate-900 font-medium">Se alle ›</a>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════ */}
      {/* SYSTEM-FOOTER — eksplisitt helse på underliggende tjenester    */}
      {/* ════════════════════════════════════════════════════════════════ */}
      <div className="px-5 py-4 bg-white border border-slate-200 rounded-md text-[11px] text-slate-500 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <span>MatrixCore v2.4.1 — sentralt panel</span>
        </div>
        <div className="flex items-center gap-4 flex-wrap">
          <span>Shopify <span className="text-emerald-600">●</span> synk OK</span>
          <span>WooCommerce <span className="text-emerald-600">●</span> synk OK</span>
          <span>Klarna <span className="text-amber-600">●</span> 8 ordre i kø</span>
          <span>Tidsstyrer <span className="text-emerald-600">●</span> kjører</span>
          <span>GPT-5 <span className="text-emerald-600">●</span> aktiv</span>
          <span>Claude <span className="text-emerald-600">●</span> aktiv</span>
          <span>Innsikts-motor <span className="text-emerald-600">●</span> sist kjørt 19:38</span>
        </div>
      </div>
    </NerveShell>
  );
}
