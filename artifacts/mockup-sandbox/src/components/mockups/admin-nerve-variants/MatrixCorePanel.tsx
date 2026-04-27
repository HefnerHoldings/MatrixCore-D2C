import { ACCENTS, AiInsightRow, Card, NerveShell, Sparkline, StatusPill, matrixcoreNav, useNerveHubSelect, useNerveNavSelect } from "./_shell";
import type { HubKey } from "./_shell";

type TrendTone = "up" | "down" | "neutral";
type HealthState = "ok" | "warn" | "crit" | "info" | "neutral";

// Bare hubs som kan navigeres FRA matrixcore — vi viser ikke matrixcore selv som tile.
type HubTileKey = Exclude<HubKey, "matrixcore">;

const accent = ACCENTS.blue;


type HubStat = { label: string; value: string; sub: string; trend: string; tone: TrendTone };
type HubTile = { id: HubTileKey; name: string; tag: string; color: string; soft: string; stats: HubStat[]; spark: number[]; breadcrumb: string };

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

type AiInsightItem = {
  tone: "kritisk" | "mulighet" | "advarsel";
  label: string;
  text: string;
  sub: string;
  hubKey: HubTileKey;
  testId: string;
};
const aiInsights: AiInsightItem[] = [
  { tone: "kritisk", label: "KRITISK · NETTBUTIKK", text: "Solkrem SPF50 går tom på 36 timer", sub: "Auto-bestilling klar i Nettbutikk-hub. Trykk for å bekrefte.",
    hubKey: "nettbutikk", testId: "ai-insight-spf50" },
  { tone: "mulighet", label: "MULIGHET · MARKED", text: "TikTok «Bronze Glow» har 5.8x ROAS — øk budsjett 50%", sub: "Estimert +12k inntekt. Innholds-hub har klar 3 nye creatives.",
    hubKey: "marked", testId: "ai-insight-tiktok-roas" },
  { tone: "advarsel", label: "ADVARSEL · KOBLINGER", text: "Klarna-shop sync forsinket — 8 ordre venter", sub: "Webhook svarer ikke. Feilsøk i Koblinger-hub.",
    hubKey: "koblinger", testId: "ai-insight-klarna-sync" },
];

type ActivityItem = { t: string; hub: string; icon: string; color: string; text: string; hubKey: HubTileKey; testId: string };
const activity: ActivityItem[] = [
  { t: "for 2 min", hub: "Nettbutikk", icon: "$", color: "bg-blue-500", text: "Ny ordre #4892 — Ingrid Halvorsen — kr 1 240",
    hubKey: "nettbutikk", testId: "activity-ordre-4892" },
  { t: "for 8 min", hub: "Markedsføring", icon: "◎", color: "bg-pink-500", text: "Kampanje «Vår-bronze» nådde 50k visninger — ROAS 5.8x",
    hubKey: "marked", testId: "activity-kampanje-var-bronze" },
  { t: "for 14 min", hub: "Innhold", icon: "✎", color: "bg-violet-500", text: "Artikkel «Slik velger du selvbruning» publisert til 4 landingssider",
    hubKey: "innhold", testId: "activity-artikkel-selvbruning" },
  { t: "for 22 min", hub: "Koblinger", icon: "⊕", color: "bg-emerald-500", text: "Ny landingsside «klarnashop.royaltan.no» aktivert",
    hubKey: "koblinger", testId: "activity-landing-klarnashop" },
  { t: "for 38 min", hub: "Nettbutikk", icon: "$", color: "bg-blue-500", text: "Lager-varsel: After-sun balm under 50 enheter (Bergen)",
    hubKey: "nettbutikk", testId: "activity-lager-aftersun" },
  { t: "for 1 t", hub: "Markedsføring", icon: "◎", color: "bg-pink-500", text: "AI pauset Google-kampanje «Selvbruning sommer» — 0x ROAS",
    hubKey: "marked", testId: "activity-google-pauset" },
  { t: "for 1 t", hub: "Innhold", icon: "✎", color: "bg-violet-500", text: "7 nye ad-creatives generert for Meta — venter review",
    hubKey: "innhold", testId: "activity-creatives-meta" },
];

// Hver hurtig-handling peker til den hub-en hvor handlingen utføres. Klikket
// går via samme hub-strip-mapping som NerveShell-toppstripa, slik at brukeren
// lander direkte i riktig hub uten ekstra mellomsteg.
type QuickAction = { label: string; icon: string; color: string; hub: HubTileKey; hubLabel: string };
const quickActions: QuickAction[] = [
  { label: "Generer artikkel", icon: "✎", color: "#7C3AED", hub: "innhold", hubLabel: "Innhold & SEO" },
  { label: "Ny kampanje", icon: "◎", color: "#DB2777", hub: "marked", hubLabel: "Markedsføring" },
  { label: "Koble butikk", icon: "⊕", color: "#059669", hub: "koblinger", hubLabel: "Koblinger" },
  { label: "Bygg landingsside", icon: "▦", color: "#059669", hub: "koblinger", hubLabel: "Koblinger" },
  { label: "Eksporter rapport", icon: "↓", color: "#2563EB", hub: "nettbutikk", hubLabel: "Nettbutikk" },
];

type HealthRow =
  | { kind: "hub"; name: string; state: HealthState; n: string; hubKey: HubTileKey; testId: string }
  | { kind: "nav"; name: string; state: HealthState; n: string; navId: string; testId: string };
const healthRows: HealthRow[] = [
  { kind: "hub", name: "Nettbutikk-hub", state: "ok",   n: "100%",          hubKey: "nettbutikk", testId: "health-nettbutikk" },
  { kind: "hub", name: "Innhold-hub",    state: "ok",   n: "100%",          hubKey: "innhold",    testId: "health-innhold" },
  { kind: "hub", name: "Marked-hub",     state: "ok",   n: "100%",          hubKey: "marked",     testId: "health-marked" },
  { kind: "hub", name: "Koblinger-hub",  state: "warn", n: "1 advarsel",    hubKey: "koblinger",  testId: "health-koblinger" },
  { kind: "nav", name: "AI-tjenester",   state: "ok",   n: "GPT-5 + Claude", navId: "ai-pol",     testId: "health-ai" },
];

export default function MatrixCorePanel() {
  // Hub-strip-handler i NerveShell-konteksten — samme bridge som toppstripen og
  // kommando-paletten bruker. null hvis komponenten åpnes utenfor admin-shell
  // (mockup-sandbox alenestående); vi nedgradere da pent til ikke-klikkbar.
  const onHubSelect = useNerveHubSelect();
  const handleHub = onHubSelect ?? (() => {});
  const onNavSelect = useNerveNavSelect();
  const handleNav = (id: string) => () => onNavSelect?.(id, "matrixcore");
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Start"]}
      pageTitle="God kveld, Silje"
      pageSubtitle="Status fra alle 4 hubs — sanntid"
      nav={matrixcoreNav("start")}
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
              onClick={() => handleHub(h.id)}
              data-testid={`tile-hub-${h.id}`}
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
      <AiInsightRow
        title="AI-innsikt på tvers av hubs"
        updated="OPPDATERT NETTOPP"
        items={aiInsights.map((it) => ({
          tone: it.tone,
          label: it.label,
          text: it.text,
          sub: it.sub,
          onClick: () => handleHub(it.hubKey),
          testId: it.testId,
        }))}
      />

      {/* Activity + Quick actions */}
      <div className="grid grid-cols-3 gap-4">
        <Card title="Aktivitet på tvers" subtitle="Siste 60 minutter" className="col-span-2"
          action={<button className={`text-[11px] ${accent.text} font-mono`}>SE ALL LOGG →</button>}
        >
          <ul className="space-y-3">
            {activity.map((a, i) => (
              <li key={i} className="border-b border-slate-100 last:border-0">
                <button
                  type="button"
                  onClick={() => handleHub(a.hubKey)}
                  data-testid={a.testId}
                  className="w-full text-left flex items-start gap-3 pb-3 last:pb-0 -mx-2 px-2 py-1 rounded-md hover:bg-slate-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  <div className={`w-7 h-7 rounded-md ${a.color} text-white grid place-items-center text-xs shrink-0`}>{a.icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-[10px] mb-0.5">
                      <span className="text-slate-400 font-mono uppercase tracking-wider">{a.t}</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono uppercase tracking-wider text-slate-500">{a.hub}</span>
                    </div>
                    <div className="text-sm text-slate-800">{a.text}</div>
                  </div>
                </button>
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
                  onClick={() => handleHub(q.hub)}
                  data-testid={`btn-quick-${q.hub}-${i}`}
                  className="w-full flex items-center gap-3 p-2.5 rounded-md border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-left"
                >
                  <div className="w-8 h-8 rounded-md grid place-items-center text-white text-sm" style={{ background: q.color }}>{q.icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800">{q.label}</div>
                    <div className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">→ {q.hubLabel}-hub</div>
                  </div>
                  <span className="text-slate-300">→</span>
                </button>
              ))}
            </div>
          </Card>

          <Card title="Helse — alle systemer">
            <ul className="space-y-1 text-[12px]">
              {healthRows.map((s, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={s.kind === "hub" ? () => handleHub(s.hubKey) : handleNav(s.navId)}
                    data-testid={s.testId}
                    className="w-full flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md hover:bg-slate-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                  >
                    <span className="text-slate-700">{s.name}</span>
                    <StatusPill tone={s.state}>{s.n}</StatusPill>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
