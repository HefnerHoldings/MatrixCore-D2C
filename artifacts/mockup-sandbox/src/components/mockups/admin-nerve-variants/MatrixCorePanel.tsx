import { ACCENTS, AiInsightRow, Card, NavSection, NerveShell, Sparkline, StatusPill } from "./_shell";

type TrendTone = "up" | "down" | "neutral";
type HealthState = "ok" | "warn" | "crit" | "info" | "neutral";

const accent = ACCENTS.blue;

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
    label: "ORGANISASJON & SIKKERHET",
    items: [
      { id: "org-profil", label: "Org-profil", icon: <span>◍</span> },
      { id: "dom-lok", label: "Domener & lokaler", icon: <span>⌂</span> },
      { id: "sso", label: "SSO & MFA", icon: <span>⛨</span> },
      { id: "ai-pol", label: "AI-policies", icon: <span>◇</span> },
      { id: "audit", label: "Audit-logg", icon: <span>≣</span> },
      { id: "fakt-abo", label: "Faktura & abonnement", icon: <span>$</span> },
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

type HubStat = { label: string; value: string; sub: string; trend: string; tone: TrendTone };
type HubTile = { id: string; name: string; tag: string; color: string; soft: string; stats: HubStat[]; spark: number[]; breadcrumb: string };

const hubTiles: HubTile[] = [
  {
    id: "nettbutikk", name: "Nettbutikk", tag: "Daglig drift av e-handel", color: "#2563EB", soft: "bg-blue-50",
    stats: [{ label: "OMSETNING I DAG", value: "485k", sub: "NOK", trend: "+5.2%", tone: "up" },
            { label: "ÅPNE ORDRE", value: "24", sub: "3 forsinket", trend: "-2 vs i går", tone: "down" }],
    spark: [40, 52, 48, 60, 55, 68, 72, 70, 78, 82, 88, 95],
    breadcrumb: "8 koblinger · 4 butikker · 4 landingssider",
  },
  {
    id: "innhold", name: "Innhold & SEO", tag: "Skap, planlegg, optimaliser", color: "#7C3AED", soft: "bg-violet-50",
    stats: [{ label: "PUBLISERT DENNE UKA", value: "18", sub: "artikler + 32 ad-creatives", trend: "+22% vs forrige", tone: "up" },
            { label: "I REVIEW-KØ", value: "7", sub: "AI-utkast", trend: "alle på 24t SLA", tone: "neutral" }],
    spark: [12, 14, 11, 16, 18, 22, 19, 24, 28, 26, 30, 32],
    breadcrumb: "GPT-5 · Claude · 142 maler",
  },
  {
    id: "marked", name: "Markedsføring", tag: "Drift trafikk, mål alt", color: "#DB2777", soft: "bg-pink-50",
    stats: [{ label: "AKTIVE KAMPANJER", value: "14", sub: "Meta · Google · TikTok", trend: "ROAS 4.2x snitt", tone: "neutral" },
            { label: "SPEND I DAG", value: "12.8k", sub: "av 50k dagsbudsjett", trend: "+18% konv.", tone: "up" }],
    spark: [3.1, 3.4, 3.2, 3.6, 3.8, 4.0, 4.2, 4.1, 4.3, 4.5, 4.4, 4.6],
    breadcrumb: "Meta · Google · TikTok · Klaviyo · SMS",
  },
  {
    id: "koblinger", name: "Koblinger", tag: "Koble til, bygg landingssider", color: "#059669", soft: "bg-emerald-50",
    stats: [{ label: "AKTIVE KOBLINGER", value: "8", sub: "alle synker", trend: "100% oppetid", tone: "up" },
            { label: "EVENTS SISTE TIME", value: "1 248", sub: "alle kilder samlet", trend: "+12% vs snitt", tone: "up" }],
    spark: [800, 920, 1050, 1100, 980, 1180, 1248],
    breadcrumb: "Woo · Shopify · 4 custom landings",
  },
];

const TONE_STYLES: Record<TrendTone, { color: string; arrow: string }> = {
  up:      { color: "text-emerald-600", arrow: "↗" },
  down:    { color: "text-rose-600",    arrow: "↘" },
  neutral: { color: "text-slate-500",   arrow: "→" },
};

const aiInsights = [
  { tone: "kritisk" as const, label: "KRITISK · NETTBUTIKK", text: "Solkrem SPF50 går tom på 36 timer", sub: "Auto-bestilling klar i Nettbutikk-hub. Trykk for å bekrefte." },
  { tone: "mulighet" as const, label: "MULIGHET · MARKED", text: "TikTok «Bronze Glow» har 5.8x ROAS — øk budsjett 50%", sub: "Estimert +12k inntekt. Innholds-hub har klar 3 nye creatives." },
  { tone: "advarsel" as const, label: "ADVARSEL · KOBLINGER", text: "Klarna-shop sync forsinket — 8 ordre venter", sub: "Webhook svarer ikke. Feilsøk i Koblinger-hub." },
];

const activity = [
  { t: "for 2 min", hub: "Nettbutikk", icon: "$", color: "bg-blue-500", text: "Ny ordre #4892 — Ingrid Halvorsen — kr 1 240" },
  { t: "for 8 min", hub: "Markedsføring", icon: "◎", color: "bg-pink-500", text: "Kampanje «Vår-bronze» nådde 50k visninger — ROAS 5.8x" },
  { t: "for 14 min", hub: "Innhold", icon: "✎", color: "bg-violet-500", text: "Artikkel «Slik velger du selvbruning» publisert til 4 landingssider" },
  { t: "for 22 min", hub: "Koblinger", icon: "⊕", color: "bg-emerald-500", text: "Ny landingsside «klarnashop.royaltan.no» aktivert" },
  { t: "for 38 min", hub: "Nettbutikk", icon: "$", color: "bg-blue-500", text: "Lager-varsel: After-sun balm under 50 enheter (Bergen)" },
  { t: "for 1 t", hub: "Markedsføring", icon: "◎", color: "bg-pink-500", text: "AI pauset Google-kampanje «Selvbruning sommer» — 0x ROAS" },
  { t: "for 1 t", hub: "Innhold", icon: "✎", color: "bg-violet-500", text: "7 nye ad-creatives generert for Meta — venter review" },
];

const quickActions = [
  { label: "Generer artikkel", icon: "✎", color: "#7C3AED", hub: "Innhold & SEO" },
  { label: "Ny kampanje", icon: "◎", color: "#DB2777", hub: "Markedsføring" },
  { label: "Koble butikk", icon: "⊕", color: "#059669", hub: "Koblinger" },
  { label: "Bygg landingsside", icon: "▦", color: "#059669", hub: "Koblinger" },
  { label: "Eksporter rapport", icon: "↓", color: "#2563EB", hub: "Nettbutikk" },
];

const healthRows: { name: string; state: HealthState; n: string }[] = [
  { name: "Nettbutikk-hub", state: "ok",   n: "100%" },
  { name: "Innhold-hub",    state: "ok",   n: "100%" },
  { name: "Marked-hub",     state: "ok",   n: "100%" },
  { name: "Koblinger-hub",  state: "warn", n: "1 advarsel" },
  { name: "AI-tjenester",   state: "ok",   n: "GPT-5 + Claude" },
];

export default function MatrixCorePanel() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Start"]}
      pageTitle="God kveld, Silje"
      pageSubtitle="Status fra alle 4 hubs — sanntid"
      nav={nav}
      accent={accent}
      liveLabel="ALLE HUBS LIVE"
      headerActions={
        <>
          <button className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider">⌘K AI-ASSISTENT</button>
          <button className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded-md hover:bg-slate-800 font-mono tracking-wider">+ KOBLE NY KILDE</button>
        </>
      }
    >
      {/* Hub-tiles — den sentrale switcher */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <div className="text-[11px] tracking-[0.2em] text-slate-500 font-mono uppercase">Hubs</div>
            <div className="text-base font-semibold text-slate-800">Velg perspektiv — alle deler samme datalag</div>
          </div>
          <div className="text-[11px] text-slate-400 font-mono">SOURCE · ALLE KILDER ▾</div>
        </div>
        <div className="grid grid-cols-4 gap-4">
          {hubTiles.map((h) => (
            <button
              key={h.id}
              className="group relative bg-white rounded-xl border border-slate-200 p-5 text-left hover:shadow-lg transition overflow-hidden"
              style={{ boxShadow: `inset 4px 0 0 ${h.color}` }}
            >
              <div
                aria-hidden
                className="absolute -top-12 -right-8 w-32 h-32 rounded-full opacity-10 blur-2xl pointer-events-none"
                style={{ background: h.color }}
              />
              <div className="flex items-start justify-between mb-3">
                <div>
                  <div className="text-[10px] tracking-[0.2em] uppercase font-mono" style={{ color: h.color }}>HUB</div>
                  <div className="text-lg font-semibold text-slate-900 leading-tight">{h.name}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{h.tag}</div>
                </div>
                <div className={`w-9 h-9 rounded-md ${h.soft} grid place-items-center`} style={{ color: h.color }}>→</div>
              </div>
              <div className="space-y-2.5 mb-3">
                {h.stats.map((s, i) => {
                  const ts = TONE_STYLES[s.tone];
                  return (
                    <div key={i}>
                      <div className="text-[9px] tracking-[0.15em] uppercase text-slate-400 font-mono">{s.label}</div>
                      <div className="flex items-baseline gap-2 mt-0.5">
                        <span className="text-xl font-semibold text-slate-900 tabular-nums">{s.value}</span>
                        <span className="text-[10px] text-slate-500">{s.sub}</span>
                      </div>
                      <div className={`text-[10px] mt-0.5 ${ts.color}`}>{ts.arrow} {s.trend}</div>
                    </div>
                  );
                })}
              </div>
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <div className="text-[10px] text-slate-400 font-mono truncate">{h.breadcrumb}</div>
                <Sparkline data={h.spark} color={h.color} height={20} />
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Cross-hub AI insights */}
      <AiInsightRow title="AI-innsikt på tvers av hubs" updated="OPPDATERT NETTOPP" items={aiInsights} />

      {/* Activity + Quick actions */}
      <div className="grid grid-cols-3 gap-4">
        <Card title="Aktivitet på tvers" subtitle="Siste 60 minutter" className="col-span-2"
          action={<button className={`text-[11px] ${accent.text} font-mono`}>SE ALL LOGG →</button>}
        >
          <ul className="space-y-3">
            {activity.map((a, i) => (
              <li key={i} className="flex items-start gap-3 pb-3 border-b border-slate-100 last:border-0 last:pb-0">
                <div className={`w-7 h-7 rounded-md ${a.color} text-white grid place-items-center text-xs shrink-0`}>{a.icon}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-[10px] mb-0.5">
                    <span className="text-slate-400 font-mono uppercase tracking-wider">{a.t}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono uppercase tracking-wider text-slate-500">{a.hub}</span>
                  </div>
                  <div className="text-sm text-slate-800">{a.text}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <div className="space-y-4">
          <Card title="Hurtig-handlinger" subtitle="Hopper rett til riktig hub">
            <div className="space-y-2">
              {quickActions.map((q, i) => (
                <button
                  key={i}
                  className="w-full flex items-center gap-3 p-2.5 rounded-md border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-left"
                >
                  <div className="w-8 h-8 rounded-md grid place-items-center text-white text-sm" style={{ background: q.color }}>{q.icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800">{q.label}</div>
                    <div className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">→ {q.hub}-hub</div>
                  </div>
                  <span className="text-slate-300">→</span>
                </button>
              ))}
            </div>
          </Card>

          <Card title="Helse — alle systemer">
            <ul className="space-y-2.5 text-[12px]">
              {healthRows.map((s, i) => (
                <li key={i} className="flex items-center justify-between">
                  <span className="text-slate-700">{s.name}</span>
                  <StatusPill tone={s.state}>{s.n}</StatusPill>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
