import { useMemo, useState } from "react";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, StatusPill, matrixcoreNav } from "./_shell";

const accent = ACCENTS.cyan;

type EventTone = "ok" | "info" | "warn" | "edit" | "sync" | "refund" | "mail" | "settings" | "login" | "tag" | "test";

type ActivityEvent = {
  id: string;
  tid: string;
  hub: "Nettbutikk" | "Innhold" | "Marked" | "Koblinger" | "MatrixCore";
  hubColor: string;
  icon: string;
  tone: EventTone;
  text: string;
  sub: string;
  bruker: string;
};

const events: ActivityEvent[] = [
  { id: "e01", tid: "14:32", hub: "Nettbutikk",  hubColor: "#3B82F6", icon: "✓", tone: "ok",       text: "Ordre #RT-10847 betalt",                          sub: "Anna Bergersen, kr 1 890 via Vipps",      bruker: "system" },
  { id: "e02", tid: "14:28", hub: "Nettbutikk",  hubColor: "#3B82F6", icon: "⊕", tone: "info",     text: "Ny kunde: Marius Olsen",                          sub: "Registrerte seg fra royal-tan.no",         bruker: "system" },
  { id: "e03", tid: "14:21", hub: "Innhold",     hubColor: "#8B5CF6", icon: "✎", tone: "edit",     text: "Artikkel «Sjattering for nordisk hud» publisert", sub: "Lagt på SEO-radar",                        bruker: "Henrik Vatn" },
  { id: "e04", tid: "14:15", hub: "Koblinger",   hubColor: "#10B981", icon: "↻", tone: "sync",     text: "Sync fullført: Shopify",                          sub: "1 600 produkter, 0 feil",                  bruker: "system" },
  { id: "e05", tid: "14:08", hub: "Nettbutikk",  hubColor: "#3B82F6", icon: "!", tone: "warn",     text: "Lager lavt: Self-Tan Mousse Light",               sub: "12 stk igjen — terskel 20",                bruker: "system" },
  { id: "e06", tid: "13:55", hub: "Nettbutikk",  hubColor: "#3B82F6", icon: "↶", tone: "refund",   text: "Refusjon kr 698",                                 sub: "#RT-10821 Solveig Eide",                   bruker: "Solveig Eide" },
  { id: "e07", tid: "13:42", hub: "Marked",      hubColor: "#EC4899", icon: "✓", tone: "ok",       text: "Kampanje «VAR2026» startet",                      sub: "Måler: Konverteringsrate",                  bruker: "Silje Larsen" },
  { id: "e08", tid: "13:30", hub: "Marked",      hubColor: "#EC4899", icon: "✉", tone: "mail",     text: "Velkomstmail sendt til Ingrid Halvorsen",         sub: "Mal: Velkommen-flyt",                      bruker: "system" },
  { id: "e09", tid: "13:22", hub: "MatrixCore",  hubColor: "#94A3B8", icon: "⚙", tone: "settings", text: "Innstillinger oppdatert",                         sub: "Frakt-pris EU",                            bruker: "Silje Larsen" },
  { id: "e10", tid: "13:15", hub: "MatrixCore",  hubColor: "#94A3B8", icon: "◉", tone: "login",    text: "Ny innlogging",                                   sub: "Silje Larsen, Oslo, IP 88.x.x.x",           bruker: "Silje Larsen" },
  { id: "e11", tid: "13:02", hub: "Nettbutikk",  hubColor: "#3B82F6", icon: "★", tone: "tag",      text: "Tagg «VIP» lagt til Anna Bergersen",              sub: "Av Solveig Eide",                          bruker: "Solveig Eide" },
  { id: "e12", tid: "12:48", hub: "Marked",      hubColor: "#EC4899", icon: "◔", tone: "test",     text: "A/B-test «VELKOMST20» nådde signifikans",          sub: "Vinner: Variant B",                        bruker: "system" },
  { id: "e13", tid: "12:32", hub: "Innhold",     hubColor: "#8B5CF6", icon: "✓", tone: "ok",       text: "AI-genereringskø: 8 artikler ferdig",             sub: "Modell: GPT-4o, kvalitet 92%",              bruker: "system" },
  { id: "e14", tid: "12:18", hub: "Koblinger",   hubColor: "#10B981", icon: "!", tone: "warn",     text: "Klaviyo-webhook feilet",                           sub: "Signature mismatch — retry 2/3",            bruker: "system" },
  { id: "e15", tid: "12:04", hub: "Nettbutikk",  hubColor: "#3B82F6", icon: "✓", tone: "ok",       text: "Ordre #RT-10846 betalt",                          sub: "Lars Pedersen, kr 489 via Klarna",          bruker: "system" },
  { id: "e16", tid: "11:48", hub: "Marked",      hubColor: "#EC4899", icon: "✎", tone: "edit",     text: "Annonse «Bronze Glow» pauset",                    sub: "ROAS under terskel 2,5x",                  bruker: "Silje Larsen" },
  { id: "e17", tid: "11:32", hub: "MatrixCore",  hubColor: "#94A3B8", icon: "⊕", tone: "info",     text: "Ny rolle tildelt: editor",                        sub: "Marius Olsen",                              bruker: "Silje Larsen" },
  { id: "e18", tid: "11:15", hub: "Innhold",     hubColor: "#8B5CF6", icon: "✎", tone: "edit",     text: "Sider redigert: «Om oss»",                         sub: "3 endringer",                              bruker: "Henrik Vatn" },
];

const dotBg: Record<EventTone, string> = {
  ok:       "bg-emerald-500",
  info:     "bg-blue-500",
  warn:     "bg-amber-500",
  edit:     "bg-violet-500",
  sync:     "bg-cyan-500",
  refund:   "bg-rose-400",
  mail:     "bg-sky-500",
  settings: "bg-slate-500",
  login:    "bg-indigo-500",
  tag:      "bg-amber-400",
  test:     "bg-pink-500",
};

const tonePill: Record<EventTone, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  ok:       "ok",
  info:     "info",
  warn:     "warn",
  edit:     "info",
  sync:     "info",
  refund:   "warn",
  mail:     "neutral",
  settings: "neutral",
  login:    "info",
  tag:      "neutral",
  test:     "info",
};

const toneLabel: Record<EventTone, string> = {
  ok:       "Fullført",
  info:     "Informasjon",
  warn:     "Varsel",
  edit:     "Redigering",
  sync:     "Sync",
  refund:   "Refusjon",
  mail:     "E-post",
  settings: "Innstilling",
  login:    "Innlogging",
  tag:      "Tagg",
  test:     "A/B-test",
};

type HubFilter = "alle" | "Nettbutikk" | "Innhold" | "Marked" | "Koblinger" | "MatrixCore";
type ToneFilter = "alle" | EventTone;

export default function Aktivitet() {
  const [hubFilter, setHubFilter] = useState<HubFilter>("alle");
  const [toneFilter, setToneFilter] = useState<ToneFilter>("alle");

  const filtered = useMemo(() => {
    return events.filter((e) => {
      if (hubFilter !== "alle" && e.hub !== hubFilter) return false;
      if (toneFilter !== "alle" && e.tone !== toneFilter) return false;
      return true;
    });
  }, [hubFilter, toneFilter]);

  const counts = useMemo(() => {
    return {
      total: events.length,
      ok: events.filter((e) => e.tone === "ok").length,
      warn: events.filter((e) => e.tone === "warn").length,
      info: events.filter((e) => e.tone === "info" || e.tone === "edit" || e.tone === "settings").length,
    };
  }, []);

  const hubFilters: { id: HubFilter; label: string; color?: string }[] = [
    { id: "alle",        label: "Alle hubs" },
    { id: "Nettbutikk",  label: "Nettbutikk", color: "#3B82F6" },
    { id: "Innhold",     label: "Innhold",    color: "#8B5CF6" },
    { id: "Marked",      label: "Marked",     color: "#EC4899" },
    { id: "Koblinger",   label: "Koblinger",  color: "#10B981" },
    { id: "MatrixCore",  label: "MatrixCore", color: "#94A3B8" },
  ];

  const toneFilters: { id: ToneFilter; label: string }[] = [
    { id: "alle",     label: "Alle typer" },
    { id: "ok",       label: "Fullført" },
    { id: "warn",     label: "Varsler" },
    { id: "edit",     label: "Redigeringer" },
    { id: "sync",     label: "Sync" },
    { id: "refund",   label: "Refusjoner" },
    { id: "login",    label: "Innlogginger" },
    { id: "settings", label: "Innstillinger" },
  ];

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Aktivitets-strøm"]}
      pageTitle="Aktivitets-strøm"
      pageSubtitle="Sanntids-hendelser fra alle hubs i organisasjonen"
      nav={matrixcoreNav("aktivitet")}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-3" data-testid="kpi-row">
        <KpiCard accent={accent} label="HENDELSER I DAG" value={String(counts.total)} sub="siste 24 timer" icon="≡" />
        <KpiCard accent={accent} label="FULLFØRTE" value={String(counts.ok)} sub="ordre, sync, kampanjer" delta="+12 vs i går" deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label="VARSLER" value={String(counts.warn)} sub="krever oppmerksomhet" deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="AKTIVE BRUKERE" value="4" sub="logget inn nå" icon="◐" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "ADVARSEL · KOBLINGER", text: "Klaviyo-webhook har feilet 2 ganger siste 30 min — bør sjekkes.", sub: "profile.updated mottar signature mismatch — sannsynlig at signing-secret er rotert hos Klaviyo." },
          { tone: "mulighet", label: "TREND",                text: "Aktivitets-volum er 18 % over snitt for denne tiden av dagen.",  sub: "Driver: økning i Marked-aktivitet etter VAR2026-kampanje gikk live." },
          { tone: "mulighet", label: "OPPSUMMERING",          text: "9 ordre, 3 publiseringer, 2 kampanje-endringer siden midnatt.",  sub: "Ingen kritiske hendelser. Sync har levert 100 % av webhooks i dag." },
        ]}
      />

      <Card title="Filtre">
        <div className="flex flex-wrap gap-2 mb-3" data-testid="filter-hub-row">
          {hubFilters.map((f) => (
            <button
              key={f.id}
              onClick={() => setHubFilter(f.id)}
              data-testid={`filter-hub-${f.id}`}
              className={`text-[12px] px-3 py-1.5 rounded-md border transition-colors ${
                hubFilter === f.id
                  ? `${accent.bg} text-white border-transparent`
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
              style={hubFilter !== f.id && f.color ? { borderLeftWidth: 3, borderLeftColor: f.color } : {}}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" data-testid="filter-tone-row">
          {toneFilters.map((f) => (
            <button
              key={f.id}
              onClick={() => setToneFilter(f.id)}
              data-testid={`filter-tone-${f.id}`}
              className={`text-[11px] px-2.5 py-1 rounded-md border transition-colors ${
                toneFilter === f.id
                  ? "bg-slate-900 text-white border-transparent"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </Card>

      <Card
        title={`Hendelser (${filtered.length})`}
        action={
          <button
            className={`text-[11px] ${accent.text} font-mono tracking-wider`}
            data-testid="btn-eksporter-csv"
          >
            → EKSPORTER CSV
          </button>
        }
      >
        <div className="divide-y divide-slate-100" data-testid="list-events">
          {filtered.map((e) => (
            <div
              key={e.id}
              className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
              data-testid={`row-event-${e.id}`}
            >
              <div className="text-[11px] text-slate-500 font-mono w-12 shrink-0 pt-1" data-testid={`text-tid-${e.id}`}>
                {e.tid}
              </div>
              <div className={`w-7 h-7 rounded-full ${dotBg[e.tone]} text-white grid place-items-center text-[12px] shrink-0`}>
                {e.icon}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-medium text-slate-900" data-testid={`text-event-${e.id}`}>{e.text}</span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded text-white font-medium"
                    style={{ background: e.hubColor }}
                    data-testid={`badge-hub-${e.id}`}
                  >
                    {e.hub}
                  </span>
                  <StatusPill tone={tonePill[e.tone]}>{toneLabel[e.tone]}</StatusPill>
                </div>
                <div className="text-[12px] text-slate-500 mt-0.5" data-testid={`text-sub-${e.id}`}>{e.sub}</div>
              </div>
              <div className="text-[11px] text-slate-500 shrink-0 pt-1" data-testid={`text-bruker-${e.id}`}>
                {e.bruker}
              </div>
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-empty">
              Ingen hendelser matcher filtrene.
            </div>
          )}
        </div>
      </Card>
    </NerveShell>
  );
}
