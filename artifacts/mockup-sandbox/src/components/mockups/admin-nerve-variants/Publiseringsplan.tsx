import { NerveShell, NavSection, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS } from "./_shell";

const accent = ACCENTS.violet;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, dot: true },
    { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
    { id: "ai", label: "AI-senter", icon: <span>◎</span> },
  ]},
  { label: "INNHOLD", items: [
    { id: "art", label: "Artikler", icon: <span>≡</span>, badge: 142 },
    { id: "sider", label: "Sider", icon: <span>▤</span>, badge: 28 },
    { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span> },
    { id: "prod", label: "Produkt-tekster", icon: <span>▣</span> },
    { id: "media", label: "Mediebibliotek", icon: <span>◧</span> },
  ]},
  { label: "GENERERING", items: [
    { id: "ko", label: "Generering-kø", icon: <span>↻</span>, badge: 14 },
    { id: "review", label: "Til review", icon: <span>!</span>, badge: 12 },
    { id: "auto", label: "Innholds-automatikk", icon: <span>↻</span>, badge: 8 },
  ]},
  { label: "SEO", items: [
    { id: "radar", label: "SEO-radar", icon: <span>◎</span> },
    { id: "kalender", label: "Publiseringsplan", icon: <span>▤</span>, active: true },
  ]},
];

type ItemKind = "artikkel" | "epost" | "sosial";

const kindStyle: Record<ItemKind, { bg: string; text: string; label: string }> = {
  artikkel: { bg: "bg-violet-100", text: "text-violet-700", label: "Artikkel" },
  epost:    { bg: "bg-pink-100",   text: "text-pink-700",   label: "E-post" },
  sosial:   { bg: "bg-cyan-100",   text: "text-cyan-700",   label: "Sosial" },
};

type DayCell = {
  d: number;
  mute?: boolean;
  today?: boolean;
  items?: { kind: ItemKind; title: string }[];
};

// April 2026 — uke starter på mandag. Apr 1 = onsdag.
// Rad 1: Mar 30, Mar 31, Apr 1, Apr 2, Apr 3, Apr 4, Apr 5
const days: DayCell[] = [
  { d: 30, mute: true }, { d: 31, mute: true },
  { d: 1,  items: [{ kind: "artikkel", title: "Sommerguide — hud & sol" }, { kind: "epost", title: "April-nyhetsbrev" }] },
  { d: 2,  items: [{ kind: "sosial",   title: "Reels — Bronze Glow" }] },
  { d: 3,  items: [{ kind: "artikkel", title: "Slik bruker du Self-Tan" }] },
  { d: 4 },
  { d: 5,  items: [{ kind: "epost",    title: "Helg-tilbud kveld" }] },

  { d: 6,  items: [{ kind: "artikkel", title: "5 myter om SPF50" }] },
  { d: 7,  items: [{ kind: "sosial",   title: "TikTok — før/etter" }] },
  { d: 8,  items: [{ kind: "artikkel", title: "After-sun ritualer" }, { kind: "epost", title: "VIP-flow steg 2" }] },
  { d: 9,  items: [{ kind: "sosial",   title: "Story — Anna B." }] },
  { d: 10, items: [{ kind: "artikkel", title: "Bronze Drops guide" }] },
  { d: 11 },
  { d: 12 },

  { d: 13, items: [{ kind: "artikkel", title: "Solskin Oil vs Mousse" }] },
  { d: 14, today: true, items: [{ kind: "artikkel", title: "Bronze Drops review" }, { kind: "epost", title: "Sommer-2026 launch" }] },
  { d: 15, items: [{ kind: "sosial",   title: "Reels — Marius O." }] },
  { d: 16, items: [{ kind: "artikkel", title: "(SPF50-mineral guide)" }] },
  { d: 17, items: [{ kind: "sosial",   title: "TikTok — produkt-klipp" }] },
  { d: 18 },
  { d: 19, items: [{ kind: "epost",    title: "Søndags-nyhetsbrev" }] },

  { d: 20, items: [{ kind: "artikkel", title: "Selvbruning + striper" }] },
  { d: 21, items: [{ kind: "sosial",   title: "Story — Solveig E." }] },
  { d: 22, items: [{ kind: "artikkel", title: "Tinted Moisturizer" }, { kind: "epost", title: "Re-engagement-flow" }] },
  { d: 23, items: [{ kind: "sosial",   title: "Reels — sommer-look" }] },
  { d: 24, items: [{ kind: "artikkel", title: "Hudtype-quiz blogg" }] },
  { d: 25 },
  { d: 26, items: [{ kind: "epost",    title: "VIP-eksklusiv kveld" }] },

  { d: 27, items: [{ kind: "artikkel", title: "Mai-kampanje teaser" }] },
  { d: 28, items: [{ kind: "sosial",   title: "TikTok — bak kulissene" }, { kind: "artikkel", title: "Ingrediens-fokus: B5" }] },
  { d: 29, items: [{ kind: "epost",    title: "Mai-nyhetsbrev" }] },
  { d: 30, items: [{ kind: "artikkel", title: "Mai-kampanjeside live" }] },
  { d: 1,  mute: true }, { d: 2, mute: true }, { d: 3, mute: true },
];

const ukedager = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];

type Tone = "ok" | "warn" | "crit" | "info" | "neutral";
type Coming = {
  dato: string;
  tid: string;
  kind: ItemKind;
  tittel: string;
  kanal: string;
  status: string;
  statusTone: Tone;
};

const kommende: Coming[] = [
  { dato: "14. apr", tid: "09:00", kind: "artikkel", tittel: "Bronze Drops review",            kanal: "royal-tan.no/blogg",   status: "Klar",       statusTone: "ok" },
  { dato: "14. apr", tid: "16:00", kind: "epost",    tittel: "Sommer-2026 launch",             kanal: "Klaviyo · 12 480 mott.", status: "Klar",     statusTone: "ok" },
  { dato: "15. apr", tid: "11:30", kind: "sosial",   tittel: "Reels — Marius O. tutorial",    kanal: "Instagram + TikTok",    status: "Vurdering",  statusTone: "warn" },
  { dato: "16. apr", tid: "08:00", kind: "artikkel", tittel: "SPF50-mineral guide (AI)",       kanal: "royal-tan.no/blogg",   status: "AI-utkast",  statusTone: "info" },
  { dato: "17. apr", tid: "13:00", kind: "sosial",   tittel: "TikTok — produkt-klipp",         kanal: "TikTok organic",       status: "Klar",       statusTone: "ok" },
  { dato: "19. apr", tid: "08:30", kind: "epost",    tittel: "Søndags-nyhetsbrev",             kanal: "Klaviyo · 24 120 mott.", status: "Klar",     statusTone: "ok" },
];

// Kapasitet per uke neste 4 uker — planlagt vs ledig
const kapasitetPlanlagt = [12, 14, 11, 9];
const kapasitetLedig    = [4, 2, 5, 7];
const kapasitetUker     = ["Uke 16", "Uke 17", "Uke 18", "Uke 19"];

export default function Publiseringsplan() {
  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Publiseringsplan"]}
      pageTitle="Publiseringsplan"
      pageSubtitle="Kalender for artikler, e-post og sosiale poster på tvers av kanaler"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden text-[12px]">
            <button className={`px-3 py-1.5 ${accent.bg} text-white`} data-testid="btn-view-month">Måned</button>
            <button className="px-3 py-1.5 bg-white text-slate-600 hover:bg-slate-50" data-testid="btn-view-week">Uke</button>
          </div>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-schedule-content">+ Planlegg innhold</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Publiseringsplan — april 2026</div>
        <div className="text-sm text-slate-500 mt-0.5">28 publiseringer planlagt denne måneden · 12 ledige plasser neste 7 dager.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="PLANLAGT 7d"          value="18" sub="alle kanaler"       delta="+4 vs forrige uke" deltaTone="up"      icon="▤" />
        <KpiCard accent={accent} label="PUBLISERT 7d"         value="28" sub="snitt 4 / dag"      delta="+18 % MoM"         deltaTone="up"      icon="✓" />
        <KpiCard accent={accent} label="FORSINKEDE"           value="2"  sub="over publiseringstid" delta="+1 siste 24 t"   deltaTone="down"    icon="!" />
        <KpiCard accent={accent} label="LEDIG KAPASITET 7d"   value="12" sub="plasser i kalender" delta="3 torsdag kveld"   deltaTone="neutral" icon="◎" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · KAPASITET", text: "AI foreslår å fylle torsdag 16. apr kveld med en SPF-relatert artikkel", sub: "Søketrend på «SPF50 mineral» har +28 % siste 14 dager. AI-utkast er klart i Generering-kø." },
          { tone: "advarsel", label: "ADVARSEL · OVERLAPP",  text: "Tre poster planlagt 22. apr kl. 11–13 — vurder spredning",            sub: "Anbefalt å flytte VIP-flow til kl. 09:30 for å unngå konkurranse om oppmerksomhet." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
      <Card
        title="Kalender — april 2026"
        subtitle="Måneds-visning · klikk dato for å planlegge"
        className="col-span-12"
        action={
          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-violet-400" />Artikkel</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-pink-400" />E-post</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-cyan-400" />Sosial</span>
          </div>
        }
      >
        <div className="grid grid-cols-7 gap-px bg-slate-200 border border-slate-200 rounded overflow-hidden">
          {ukedager.map((u) => (
            <div key={u} className="bg-slate-50 text-[10px] tracking-wider uppercase text-slate-500 font-semibold py-2 text-center">
              {u}
            </div>
          ))}
          {days.map((day, i) => (
            <div
              key={i}
              className={`min-h-[100px] p-1.5 ${day.mute ? "bg-slate-50/60" : "bg-white"} ${day.today ? "ring-2 ring-violet-500 ring-inset" : ""}`}
              data-testid={`day-cell-${i}`}
            >
              <div className={`text-[11px] font-semibold mb-1 ${day.mute ? "text-slate-400" : day.today ? "text-violet-600" : "text-slate-700"}`}>
                {day.d}
                {day.today && <span className="ml-1 text-[9px] tracking-wider uppercase text-violet-600">i dag</span>}
              </div>
              <div className="space-y-1">
                {day.items?.slice(0, 3).map((it, j) => (
                  <div
                    key={j}
                    className={`text-[10px] px-1.5 py-0.5 rounded truncate ${kindStyle[it.kind].bg} ${kindStyle[it.kind].text}`}
                    title={`${kindStyle[it.kind].label}: ${it.title}`}
                    data-testid={`day-item-${i}-${j}`}
                  >
                    {it.title}
                  </div>
                ))}
                {day.items && day.items.length > 3 && (
                  <div className="text-[10px] text-slate-500 px-1.5">+{day.items.length - 3} flere</div>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Kommende publiseringer"
          subtitle="Neste 7 dager"
          className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-upcoming">Se alle →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {kommende.map((k, i) => (
              <li key={i} className="py-2.5 flex items-center gap-3" data-testid={`row-coming-${i}`}>
                <div className="text-[11px] font-mono text-slate-500 w-16 shrink-0 leading-tight">
                  <div className="font-semibold text-slate-700">{k.dato}</div>
                  <div>{k.tid}</div>
                </div>
                <div className={`w-6 h-6 rounded grid place-items-center text-[11px] shrink-0 ${kindStyle[k.kind].bg} ${kindStyle[k.kind].text}`}>
                  {k.kind === "artikkel" ? "✎" : k.kind === "epost" ? "✉" : "◎"}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{k.tittel}</div>
                  <div className="text-[11px] text-slate-500 truncate">{k.kanal}</div>
                </div>
                <StatusPill tone={k.statusTone}>{k.status}</StatusPill>
              </li>
            ))}
          </ul>
        </Card>

        <Card
          title="Kapasitet per uke"
          subtitle="Neste 4 uker — planlagt vs ledig"
          className="col-span-6"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-violet-500" />Planlagt</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-300" />Ledig</span>
            </div>
          }
        >
          <div className="space-y-3">
            {kapasitetUker.map((u, i) => {
              const total = kapasitetPlanlagt[i] + kapasitetLedig[i];
              const planlagtPct = (kapasitetPlanlagt[i] / total) * 100;
              return (
                <div key={u} data-testid={`row-capacity-${i}`}>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="font-semibold text-slate-700">{u}</span>
                    <span className="text-slate-500">
                      <span className="font-semibold text-slate-700 tabular-nums">{kapasitetPlanlagt[i]}</span> planlagt ·{" "}
                      <span className="tabular-nums">{kapasitetLedig[i]}</span> ledig
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-slate-100 overflow-hidden flex">
                    <div className="h-full bg-violet-500" style={{ width: `${planlagtPct}%` }} />
                    <div className="h-full bg-slate-300" style={{ width: `${100 - planlagtPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <Bars data={kapasitetPlanlagt} color={accent.hex} labels={kapasitetUker} height={80} />
          </div>
          <div className="mt-3 text-[11px] text-slate-500">
            Snitt-belegg neste 4 uker: <span className="font-semibold text-slate-800">73 %</span>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
