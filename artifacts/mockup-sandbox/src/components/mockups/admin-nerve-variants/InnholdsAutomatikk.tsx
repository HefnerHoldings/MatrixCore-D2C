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
    { id: "auto", label: "Innholds-automatikk", icon: <span>↻</span>, badge: 8, active: true },
  ]},
  { label: "SEO", items: [
    { id: "radar", label: "SEO-radar", icon: <span>◎</span> },
    { id: "kalender", label: "Publiseringsplan", icon: <span>▤</span> },
  ]},
];


type Tone = "ok" | "warn" | "crit" | "info" | "neutral";
type ModelKey = "Sonnet" | "Haiku" | "GPT-4o";

const modelChip: Record<ModelKey, string> = {
  "Sonnet": "bg-violet-50 text-violet-700",
  "Haiku":  "bg-emerald-50 text-emerald-700",
  "GPT-4o": "bg-blue-50 text-blue-700",
};

type Pipeline = {
  navn: string;
  trigger: string;
  modell: ModelKey;
  autoPub: boolean;
  kjort: number;
  godkjent: number;
  status: string;
  statusTone: Tone;
};

const pipelines: Pipeline[] = [
  { navn: "Sesong-keywords (sommer)",       trigger: "Sesong",                  modell: "Sonnet", autoPub: true,  kjort: 32, godkjent: 88, status: "Aktiv",   statusTone: "ok"   },
  { navn: "Ny kategori → 5 produkt-tekster", trigger: "Ny kategori",             modell: "Sonnet", autoPub: false, kjort: 12, godkjent: 92, status: "Aktiv",   statusTone: "ok"   },
  { navn: "Lav-trafikk-keyword-fyller",     trigger: "Lav-trafikk-keyword",     modell: "Haiku",  autoPub: true,  kjort: 48, godkjent: 74, status: "Aktiv",   statusTone: "ok"   },
  { navn: "Konkurrent-gap → blogg",         trigger: "Konkurrent-gap",          modell: "GPT-4o", autoPub: false, kjort: 18, godkjent: 56, status: "Aktiv",   statusTone: "ok"   },
  { navn: "Manglende produkt-tekst",        trigger: "Manglende produkt-tekst", modell: "Haiku",  autoPub: true,  kjort: 38, godkjent: 81, status: "Aktiv",   statusTone: "ok"   },
  { navn: "RSS-import (skjønnhets-blogger)", trigger: "RSS-import",              modell: "Sonnet", autoPub: false, kjort: 14, godkjent: 42, status: "Pauset",  statusTone: "warn" },
  { navn: "Anmeldelse-respons (Trustpilot)", trigger: "Anmeldelse-respons",      modell: "Haiku",  autoPub: true,  kjort: 14, godkjent: 96, status: "Aktiv",   statusTone: "ok"   },
  { navn: "Ukentlig oppsummering — VIP",    trigger: "Ukentlig oppsummering",   modell: "GPT-4o", autoPub: false, kjort: 8,  godkjent: 38, status: "Feilet",  statusTone: "crit" },
];

type QueueItem = {
  tid: string;
  pipeline: string;
  hva: string;
  kanal: string;
  tokens: string;
};

const koen: QueueItem[] = [
  { tid: "om 12 min", pipeline: "Sesong-keywords (sommer)",      hva: "Artikkel om vinter-bronze for nordmenn",       kanal: "Blogg",       tokens: "4 200" },
  { tid: "om 1 t",    pipeline: "Manglende produkt-tekst",       hva: "Beskrivelse for Express Bronze Tan 100ml",     kanal: "SEO-side",    tokens: "1 800" },
  { tid: "om 2 t",    pipeline: "Anmeldelse-respons (Trustpilot)", hva: "Svar på 4 nye anmeldelser fra royal-tan.no", kanal: "Trustpilot",  tokens: "1 200" },
  { tid: "om 3 t",    pipeline: "Konkurrent-gap → blogg",         hva: "Sammenligning Self-Tan Mousse Light vs konk.", kanal: "Blogg",       tokens: "5 600" },
  { tid: "om 5 t",    pipeline: "Lav-trafikk-keyword-fyller",     hva: "12 utkast for «bronze drops vinter 2026»",     kanal: "SEO-side",    tokens: "8 400" },
  { tid: "om 8 t",    pipeline: "Ukentlig oppsummering — VIP",    hva: "Nyhetsbrev til 1 248 VIP-medlemmer",           kanal: "Nyhetsbrev",  tokens: "3 100" },
];

const ytelseBars = [88, 92, 74, 56, 81, 42, 96, 38];
const ytelseLabels = ["Sesong", "Ny kat.", "Lav-traf.", "Konk.", "Mangler", "RSS", "Anmeld.", "Ukentlig"];

const kalender = [
  { dag: "Man", n: 3 },
  { dag: "Tir", n: 5 },
  { dag: "Ons", n: 4 },
  { dag: "Tor", n: 6, today: true },
  { dag: "Fre", n: 8 },
  { dag: "Lør", n: 2 },
  { dag: "Søn", n: 1 },
];

type Regel = {
  navn: string;
  beskrivelse: string;
  terskel?: string;
  paa: boolean;
};

const regler: Regel[] = [
  { navn: "Plagiat-sjekk",                       beskrivelse: "Sjekker mot egne artikler og topp-100 Google-resultater før godkjenning.", terskel: "Maks 12 % overlapp", paa: true },
  { navn: "Brand-stemme-validering",             beskrivelse: "AI sammenligner mot Royal Tan-stemme-prompt og avviser ved stort avvik.",   terskel: "Min. score 78/100", paa: true },
  { navn: "Faktasjekk mot interne kilder",       beskrivelse: "Verifiserer påstander mot produkt-blad, ingredienser og FDA-regler.",      terskel: "100 % match påkrevd", paa: true },
  { navn: "Manuell godkjenning over 1 000 ord",  beskrivelse: "Lange artikler ruter alltid til redaksjon — uavhengig av AI-konfidens.",   terskel: "Grense: 1 000 ord", paa: true },
];

export default function InnholdsAutomatikk() {
  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Innholds-automatikk"]}
      pageTitle="Innholds-automatikk"
      pageSubtitle="AI-pipelines fra trigger til publisert — kalender, kø og kvalitetsporten"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-pipeline">⊕ Importer pipeline</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-pipeline">+ Ny pipeline</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Innholds-automatikk — 12 aktive pipelines</div>
        <div className="text-sm text-slate-500 mt-0.5">184 kjøringer siste 7 dager · 67 auto-publisert · 14 elementer i godkjennings-kø.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE PIPELINES"   value="12"  sub="av totalt 18 oppsatte"      delta="+2 siste mnd"     deltaTone="up"      icon="↻" />
        <KpiCard accent={accent} label="KJØRT 7d"           value="184" sub="snitt 26 / dag"             delta="+18 % vs forrige" deltaTone="up"      icon="◎" />
        <KpiCard accent={accent} label="AUTO-PUBLISERT 7d"  value="67"  sub="36 % av alle kjøringer"     delta="+12 vs forrige"   deltaTone="up"      icon="✓" />
        <KpiCard accent={accent} label="GODKJENNINGS-KØ"    value="14"  sub="venter på redaksjonell sjekk" delta="3 over SLA"      deltaTone="down"    icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · SESONG", text: "Auto-pipeline for sesong-keywords ville produsert 12 artikler", sub: "AI har sett etterspørsel rundt «vinter-bronze» og «julegave-self-tan» — start pipeline for å fange trafikk." },
          { tone: "advarsel", label: "ADVARSEL · KVALITET", text: "3 pipelines har høy avvisningsrate over 40 %", sub: "RSS-import, Konkurrent-gap og Ukentlig oppsummering — vurder bytte av modell eller juster prompt-mal." },
          { tone: "mulighet", label: "INFO · KOSTNAD", text: "Claude Haiku-bytte sparte kr 1 240 denne uken", sub: "Bytte fra Sonnet til Haiku på lav-kompleksitet-pipelines holdt godkjennings-rate stabil." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Aktive pipelines"
          subtitle="Sortert etter siste kjøring"
          className="col-span-7"
          action={
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Søk pipeline…"
                className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid="input-search-pipelines"
              />
              <select className="text-[11px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-600" data-testid="select-filter-status">
                <option>Alle statuser</option>
                <option>Aktiv</option>
                <option>Pauset</option>
                <option>Feilet</option>
              </select>
            </div>
          }
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Pipeline</th>
                <th className="text-left">Trigger</th>
                <th className="text-left">Modell</th>
                <th className="text-center">Auto-pub.</th>
                <th className="text-right">Kjørt 7d</th>
                <th className="text-right">Godkjent</th>
                <th className="text-left pl-2">Status</th>
                <th className="text-right pr-2">Handling</th>
              </tr>
            </thead>
            <tbody>
              {pipelines.map((p, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60" data-testid={`row-pipeline-${i}`}>
                  <td className="py-2.5 font-medium text-slate-800">
                    <div className="truncate max-w-[200px]">{p.navn}</div>
                  </td>
                  <td className="text-[11px] text-slate-600">{p.trigger}</td>
                  <td>
                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${modelChip[p.modell]}`}>{p.modell}</span>
                  </td>
                  <td className="text-center">
                    <button
                      type="button"
                      className={`relative inline-flex h-4 w-7 rounded-full transition ${p.autoPub ? accent.bg : "bg-slate-200"}`}
                      data-testid={`toggle-auto-${i}`}
                      aria-pressed={p.autoPub}
                    >
                      <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition ${p.autoPub ? "left-3.5" : "left-0.5"}`} />
                    </button>
                  </td>
                  <td className="text-right tabular-nums text-slate-700 text-[12px]">{p.kjort}</td>
                  <td className="text-right">
                    <span className={`tabular-nums font-semibold text-[12px] ${p.godkjent >= 80 ? "text-emerald-600" : p.godkjent >= 60 ? "text-amber-600" : "text-rose-600"}`}>
                      {p.godkjent} %
                    </span>
                  </td>
                  <td className="pl-2"><StatusPill tone={p.statusTone}>{p.status}</StatusPill></td>
                  <td className="text-right pr-2">
                    <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-edit-pipeline-${i}`}>Rediger →</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card
          title="Neste-kjøring-kø"
          subtitle="6 oppføringer planlagt"
          className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-queue">Se hele køen →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {koen.map((k, i) => (
              <li key={i} className="py-3 first:pt-0 last:pb-0" data-testid={`row-queue-${i}`}>
                <div className="flex items-start justify-between gap-3 mb-1">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-slate-500">{k.tid}</div>
                    <div className="text-sm font-medium text-slate-800 truncate">{k.pipeline}</div>
                  </div>
                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${accent.soft} ${accent.text} shrink-0`}>{k.kanal}</span>
                </div>
                <div className="text-[12px] text-slate-600 mb-2 leading-snug">{k.hva}</div>
                <div className="flex items-center justify-between">
                  <div className="text-[10px] text-slate-500">≈ {k.tokens} tokens</div>
                  <div className="flex items-center gap-2">
                    <button className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50" data-testid={`btn-skip-${i}`}>Hopp over</button>
                    <button className={`text-[11px] ${accent.bg} text-white rounded-md px-2 py-1`} data-testid={`btn-run-now-${i}`}>Kjør nå</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Pipeline-ytelse siste 30d"
          subtitle="Auto-godkjennings-rate per pipeline"
          className="col-span-8"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-export-perf">Eksporter →</button>}
        >
          <Bars data={ytelseBars} color={accent.hex} labels={ytelseLabels} height={160} />
          <div className="text-[11px] text-slate-500 text-center mt-3">
            Snitt-godkjennings-rate: <span className="font-semibold text-slate-800">71 %</span> · Beste: <span className="font-semibold text-emerald-600">96 %</span> (Anmeldelse-respons)
          </div>
        </Card>

        <Card
          title="Innholds-kalender denne uken"
          subtitle="Planlagte AI-genereringer per dag"
          className="col-span-4"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-open-calendar">Åpne →</button>}
        >
          <div className="grid grid-cols-7 gap-1.5">
            {kalender.map((c, i) => {
              const max = Math.max(...kalender.map((k) => k.n));
              const pct = (c.n / max) * 100;
              return (
                <div
                  key={i}
                  className={`rounded-md border p-2 text-center ${c.today ? "border-violet-500 bg-violet-50" : "border-slate-200 bg-white"}`}
                  data-testid={`day-${c.dag.toLowerCase()}`}
                >
                  <div className={`text-[10px] tracking-wider uppercase font-semibold ${c.today ? "text-violet-700" : "text-slate-500"}`}>{c.dag}</div>
                  <div className={`text-lg font-bold tabular-nums mt-1 ${c.today ? "text-violet-700" : "text-slate-800"}`}>{c.n}</div>
                  <div className="h-1 rounded-full bg-slate-100 mt-1.5 overflow-hidden">
                    <div className={`h-full ${c.today ? "bg-violet-500" : accent.bg}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            Totalt denne uken: <span className="font-semibold text-slate-800">29 genereringer</span> · I dag: <span className="font-semibold text-violet-700">6</span>
          </div>
        </Card>

        <Card
          title="Kvalitetsport-regler"
          subtitle="Aktive sjekker før auto-publisering"
          className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-edit-rules">Rediger regler →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {regler.map((r, i) => (
              <li key={i} className="py-3 first:pt-0 last:pb-0 flex items-start gap-4" data-testid={`row-rule-${i}`}>
                <button
                  type="button"
                  className={`relative inline-flex h-5 w-9 rounded-full transition shrink-0 mt-0.5 ${r.paa ? accent.bg : "bg-slate-200"}`}
                  data-testid={`toggle-rule-${i}`}
                  aria-pressed={r.paa}
                >
                  <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${r.paa ? "left-4.5" : "left-0.5"}`} style={{ left: r.paa ? "1.125rem" : "0.125rem" }} />
                </button>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <div className="text-sm font-semibold text-slate-800">{r.navn}</div>
                    <StatusPill tone={r.paa ? "ok" : "neutral"}>{r.paa ? "På" : "Av"}</StatusPill>
                  </div>
                  <div className="text-[12px] text-slate-500 mt-0.5">{r.beskrivelse}</div>
                </div>
                {r.terskel && (
                  <div className="shrink-0 w-56">
                    <div className="text-[10px] tracking-wider uppercase text-slate-500 mb-1">Terskel</div>
                    <input
                      type="text"
                      defaultValue={r.terskel}
                      className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-violet-500"
                      data-testid={`input-threshold-${i}`}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
