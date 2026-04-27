import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, NavSection } from "./_shell";

const accent = ACCENTS.cyan;

const nav: NavSection[] = [
  { label: "MATRIXCORE", items: [
    { id: "start", label: "Start", icon: <span>⌂</span>, dot: true },
    { id: "sok", label: "Global søk", icon: <span>⌕</span> },
    { id: "varsler", label: "Varsler", icon: <span>◔</span>, badge: 7, active: true },
  ]},
  { label: "HUBS", items: [
    { id: "hub-nett", label: "Nettbutikk", icon: <span>$</span>, badge: "24" },
    { id: "hub-innhold", label: "Innhold & SEO", icon: <span>✎</span>, badge: "3" },
    { id: "hub-marked", label: "Markedsføring", icon: <span>◎</span> },
    { id: "hub-kobl", label: "Koblinger", icon: <span>⊕</span>, badge: "8" },
  ]},
  { label: "VERKTØY", items: [
    { id: "ai", label: "AI-assistent", icon: <span>◇</span> },
    { id: "rapport", label: "Rapport-bygger", icon: <span>≡</span> },
    { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12" },
  ]},
  { label: "ADMIN", items: [
    { id: "team", label: "Team & roller", icon: <span>◉</span> },
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span> },
  ]},
];

type Severity = "crit" | "warn" | "info" | "neutral";
const sevDot: Record<Severity, string> = {
  crit: "bg-rose-500",
  warn: "bg-amber-500",
  info: "bg-blue-500",
  neutral: "bg-slate-400",
};
const sevLabel: Record<Severity, string> = {
  crit: "Kritisk",
  warn: "Advarsel",
  info: "Info",
  neutral: "Notis",
};

type Source = "NETTBUTIKK" | "INNHOLD" | "MARKEDSFØRING" | "KOBLINGER" | "MATRIXCORE";
const sourceBadge: Record<Source, string> = {
  NETTBUTIKK: "bg-blue-50 text-blue-700",
  INNHOLD: "bg-violet-50 text-violet-700",
  MARKEDSFØRING: "bg-pink-50 text-pink-700",
  KOBLINGER: "bg-emerald-50 text-emerald-700",
  MATRIXCORE: "bg-cyan-50 text-cyan-700",
};

type Notice = {
  sev: Severity;
  title: string;
  ctx: string;
  src: Source;
  time: string;
};

const notices: Notice[] = [
  { sev: "crit", title: "SPF50 Mineral går tom om 36 timer", ctx: "Lager Oslo: 28 stk · salgshastighet 19/dag · ingen innkjøp registrert", src: "NETTBUTIKK", time: "for 4 min" },
  { sev: "crit", title: "Klarna webhook svarer ikke", ctx: "8 ordre venter på betalingsbekreftelse · siste vellykket sync 38 min siden", src: "KOBLINGER", time: "for 12 min" },
  { sev: "warn", title: "TikTok-kampanje «Bronze Glow» nær dagsbudsjett", ctx: "kr 14 820 av kr 16 000 brukt · 18 t igjen av dagen", src: "MARKEDSFØRING", time: "for 22 min" },
  { sev: "warn", title: "3 produkt-tekster avviker fra merkevare-stemme", ctx: "AI-utkast for Self-Tan Mousse Light · over 4 t i review-kø", src: "INNHOLD", time: "for 38 min" },
  { sev: "info", title: "Ny abonnent på Sommer-2026-flow", ctx: "Solveig Eide meldte seg på via royal-tan.no/sommer-2026", src: "MARKEDSFØRING", time: "for 1 t" },
  { sev: "info", title: "Refusjon registrert — ordre #4881", ctx: "Lars Pedersen · kr 489 · After-Sun Balm · automatisk godkjent", src: "NETTBUTIKK", time: "for 1 t" },
  { sev: "neutral", title: "Daglig rapport klar", ctx: "Salg 485k · ROAS 5.8x · Lager-status grønn for 78 av 87 SKUer", src: "MATRIXCORE", time: "for 2 t" },
  { sev: "neutral", title: "Brukerlogg eksportert", ctx: "Henrik Vatn lastet ned audit-logg for siste 30 dager", src: "MATRIXCORE", time: "for 3 t" },
];

const timeline = [2, 1, 0, 1, 0, 1, 2, 3, 5, 6, 8, 7, 9, 11, 8, 6, 4, 5, 3, 2, 4, 6, 5, 3];
const timelineLabels = ["00", "", "02", "", "04", "", "06", "", "08", "", "10", "", "12", "", "14", "", "16", "", "18", "", "20", "", "22", ""];

const hubs = [
  { id: "nett", label: "Nettbutikk" },
  { id: "innhold", label: "Innhold & SEO" },
  { id: "marked", label: "Markedsføring" },
  { id: "kobl", label: "Koblinger" },
  { id: "mc", label: "MatrixCore" },
];

const severities: { id: Severity; label: string }[] = [
  { id: "crit", label: "Kritisk" },
  { id: "warn", label: "Advarsel" },
  { id: "info", label: "Info" },
  { id: "neutral", label: "Notis" },
];

export default function Varsler() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Varsler"]}
      pageTitle="Varsler"
      pageSubtitle="Innboks for systemvarsler på tvers av alle 4 hubs"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-mark-all-read">✓ Marker alle som lest</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-notification-rules">⚙ Varsel-regler</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Innboks</div>
        <div className="text-sm text-slate-500 mt-0.5">7 uleste varsler · 2 kritiske krever handling</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ULESTE" value="7" sub="2 over 1 t gamle" delta="-3 vs i går" deltaTone="up" icon="◔" />
        <KpiCard accent={accent} label="KRITISKE" value="2" sub="krever handling nå" delta="+1 siste time" deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="AUTO-LØST I DAG" value="18" sub="av 28 totalt" delta="64% rate" deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label="MED-SVAR-SLA" value="92%" sub="snitt-tid 4 min" delta="+4pp denne uka" deltaTone="up" icon="◎" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk", label: "KRITISK · NETTBUTIKK", text: "SPF50 Mineral går tom på 36 timer — opprett innkjøp nå", sub: "Auto-bestilling 200 stk fra Anwar Distribution er klar. Trykk for å bekrefte." },
          { tone: "advarsel", label: "ADVARSEL · KOBLINGER", text: "Klarna webhook har 38 min latens — 8 ordre venter", sub: "Trolig timeout hos Klarna. Re-sync klar i Koblinger-hub." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Innboks" subtitle="Sortert etter tid · siste 24 t" className="col-span-8"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-show-all-notifications">Se all varsel-historikk →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {notices.map((n, i) => (
              <li key={i} className="flex items-start gap-3 py-3" data-testid={`notification-row-${i}`}>
                <div className={`w-2.5 h-2.5 rounded-full ${sevDot[n.sev]} mt-1.5 shrink-0`} aria-label={sevLabel[n.sev]} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                    <span className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${sourceBadge[n.src]}`}>{n.src}</span>
                    <StatusPill tone={n.sev}>{sevLabel[n.sev]}</StatusPill>
                  </div>
                  <div className="text-[12px] text-slate-500 truncate">{n.ctx}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-[11px] text-slate-400 font-mono whitespace-nowrap">{n.time}</span>
                  <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-view-notification-${i}`}>Vis →</button>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Filter" subtitle="Begrens innboksen" className="col-span-4">
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Per hub</div>
              <div className="space-y-1.5">
                {hubs.map((h) => (
                  <label key={h.id} className="flex items-center gap-2 text-slate-700" data-testid={`filter-hub-${h.id}`}>
                    <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid={`checkbox-filter-hub-${h.id}`} />
                    <span>{h.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="border-t border-slate-100 pt-4">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Per alvorlighet</div>
              <div className="space-y-1.5">
                {severities.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-slate-700" data-testid={`filter-severity-${s.id}`}>
                    <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid={`checkbox-filter-severity-${s.id}`} />
                    <span className={`w-2 h-2 rounded-full ${sevDot[s.id]}`} />
                    <span>{s.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="border-t border-slate-100 pt-4">
              <label className="flex items-center justify-between text-slate-700" data-testid="filter-hide-resolved">
                <span>Skjul løste</span>
                <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid="checkbox-filter-hide-resolved" />
              </label>
            </div>
          </div>
        </Card>

        <Card title="Tidslinje siste 24 t" subtitle="Antall varsler per time" className="col-span-12">
          <Bars data={timeline} color={accent.hex} labels={timelineLabels} height={160} highlight={13} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Total siste 24 t: <span className="font-semibold text-slate-800">96 varsler</span></div>
            <div>Topp-time: <span className="font-semibold text-slate-800">14:00 — 11 varsler</span></div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
