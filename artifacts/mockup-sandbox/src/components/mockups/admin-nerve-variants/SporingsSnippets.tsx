import { useMemo, useState } from "react";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, StatusPill, koblingerNav } from "./_shell";

const accent = ACCENTS.emerald;

type SnippetStatus = "aktiv" | "test" | "feil" | "deaktivert";

type Snippet = {
  id: string;
  navn: string;
  type: string;
  mark: string;
  color: string;
  snippetId: string;
  status: SnippetStatus;
  hendelser24: string;
  sider: string;
  sistSett: string;
  formaal: string;
};

const snippets: Snippet[] = [
  { id: "meta",     navn: "Meta Pixel",                type: "Annonse-sporing",      mark: "M",   color: "#0668E1",  snippetId: "892412048",            status: "aktiv",      hendelser24: "12 480",  sider: "Alle sider",                  sistSett: "for 4 sek",  formaal: "Konvertering, retargeting" },
  { id: "ga4",      navn: "Google Analytics 4",        type: "Web-analyse",          mark: "G",   color: "#F9AB00",  snippetId: "G-XKL92MNP4",          status: "aktiv",      hendelser24: "18 240",  sider: "Alle sider",                  sistSett: "for 2 sek",  formaal: "Trafikk, atferd, attribusjon" },
  { id: "gtm",      navn: "Google Tag Manager",        type: "Tag-orkestrering",      mark: "T",   color: "#246FDB",  snippetId: "GTM-N7K2P9",           status: "aktiv",      hendelser24: "—",       sider: "Alle sider",                  sistSett: "for 1 sek",  formaal: "Sentral tag-administrasjon" },
  { id: "tiktok",   navn: "TikTok Pixel",              type: "Annonse-sporing",      mark: "T",   color: "#000000",  snippetId: "C2KP4HM89D",           status: "aktiv",      hendelser24: "4 120",   sider: "Alle sider",                  sistSett: "for 18 sek", formaal: "Konvertering, retargeting" },
  { id: "klaviyo",  navn: "Klaviyo Onsite",            type: "E-post-sporing",       mark: "K",   color: "#FF6900",  snippetId: "PUBLIC-K48201",        status: "aktiv",      hendelser24: "1 840",   sider: "Alle sider",                  sistSett: "for 22 sek", formaal: "Profil-berikelse, e-post-flows" },
  { id: "pinterest",navn: "Pinterest Tag",             type: "Annonse-sporing",      mark: "P",   color: "#E60023",  snippetId: "29892014821",          status: "test",       hendelser24: "248",     sider: "Produkt + sjekkout",          sistSett: "for 4 min",  formaal: "Konvertering — pilottest" },
  { id: "linkedin", navn: "LinkedIn Insight Tag",      type: "B2B-sporing",          mark: "L",   color: "#0A66C2",  snippetId: "8920148",              status: "deaktivert", hendelser24: "0",       sider: "Ingen",                       sistSett: "for 14 dager", formaal: "B2B-leads — ingen aktiv kampanje" },
  { id: "hotjar",   navn: "Hotjar",                    type: "Atferd-opptak",        mark: "H",   color: "#FD3A5C",  snippetId: "3892014",              status: "aktiv",      hendelser24: "2 480",   sider: "Sjekkout-flyt",                sistSett: "for 12 sek", formaal: "Heatmap, session-replay" },
  { id: "clarity",  navn: "Microsoft Clarity",         type: "Atferd-opptak",        mark: "C",   color: "#1B7BC5",  snippetId: "k8m92pq401",           status: "aktiv",      hendelser24: "3 120",   sider: "Alle sider",                  sistSett: "for 8 sek",  formaal: "Heatmap, friksjons-analyse" },
  { id: "snapchat", navn: "Snap Pixel",                type: "Annonse-sporing",      mark: "S",   color: "#FFFC00",  snippetId: "5d92n8p4m",            status: "feil",       hendelser24: "12",      sider: "Alle sider",                  sistSett: "for 38 min", formaal: "Konvertering — auth-feil" },
];

const statusPill: Record<SnippetStatus, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  aktiv:       "ok",
  test:        "info",
  feil:        "crit",
  deaktivert:  "neutral",
};

const statusLabel: Record<SnippetStatus, string> = {
  aktiv:       "Aktiv",
  test:        "Pilot",
  feil:        "Feil",
  deaktivert:  "Av",
};

type StatusFilter = "alle" | SnippetStatus;

function SnippetMark({ s }: { s: Snippet }) {
  const lightOnDark = s.color === "#FFFC00" ? "text-slate-900" : "text-white";
  return (
    <span
      className={`w-7 h-7 rounded grid place-items-center text-[12px] font-bold shrink-0 ${lightOnDark}`}
      style={{ background: s.color }}
    >
      {s.mark}
    </span>
  );
}

export default function SporingsSnippets() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("alle");

  const filtered = useMemo(() => {
    if (statusFilter === "alle") return snippets;
    return snippets.filter((s) => s.status === statusFilter);
  }, [statusFilter]);

  const counts = useMemo(() => ({
    total:    snippets.length,
    aktive:   snippets.filter((s) => s.status === "aktiv").length,
    feil:     snippets.filter((s) => s.status === "feil").length,
    test:     snippets.filter((s) => s.status === "test").length,
  }), []);

  const filters: { id: StatusFilter; label: string }[] = [
    { id: "alle",       label: `Alle (${counts.total})` },
    { id: "aktiv",      label: `Aktive (${counts.aktive})` },
    { id: "test",       label: `Pilot (${counts.test})` },
    { id: "feil",       label: `Feil (${counts.feil})` },
    { id: "deaktivert", label: "Av" },
  ];

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Infrastruktur", "Sporings-snippets"]}
      pageTitle="Sporings-snippets"
      pageSubtitle="Tredjeparts-piksler og analytiske tagger på nettstedet"
      nav={koblingerNav("tracking")}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-3" data-testid="kpi-row">
        <KpiCard accent={accent} label="SNIPPETS TOTALT" value={String(counts.total)}  sub="installert i butikk" icon="≡" />
        <KpiCard accent={accent} label="AKTIVE"          value={String(counts.aktive)} sub="sender data nå"      delta="alle leverer" deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label="I PILOT"         value={String(counts.test)}   sub="begrenset utrulling" icon="◔" />
        <KpiCard accent={accent} label="MED FEIL"        value={String(counts.feil)}   sub="krever handling"     deltaTone="down" icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk",  label: "KRITISK · SNAP",     text: "Snap Pixel har auth-feil — ingen events siste 38 min.",          sub: "Token må fornyes via OAuth-flyt. Hopp til Snap-koblingen for å reparere." },
          { tone: "mulighet", label: "OPPSUMMERING",        text: "9 av 10 snippets sender data normalt; samlet 42 540 events siste 24 t.", sub: "Meta Pixel og GA4 leverer størst volum. Ingen latens-anomalier oppdaget." },
          { tone: "advarsel", label: "ADVARSEL · PINTEREST", text: "Pinterest Tag har lavere volum enn forventet.",                  sub: "Kun aktiv på produkt + sjekkout. Vurder å rulle ut til alle sider når pilottest er fullført." },
        ]}
      />

      <Card title="Filtre">
        <div className="flex flex-wrap gap-2" data-testid="filter-row">
          {filters.map((f) => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id)}
              data-testid={`filter-status-${f.id}`}
              className={`text-[12px] px-3 py-1.5 rounded-md border transition-colors ${
                statusFilter === f.id
                  ? `${accent.bg} text-white border-transparent`
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </Card>

      <Card
        title={`Snippets (${filtered.length})`}
        action={
          <div className="flex gap-2 items-center">
            <button
              className={`text-[11px] ${accent.text} font-mono tracking-wider`}
              data-testid="btn-eksporter"
            >
              → EKSPORTER LISTE
            </button>
            <button
              className="text-[11px] text-white rounded px-2.5 py-1 font-mono tracking-wider"
              style={{ background: accent.hex }}
              data-testid="btn-ny-snippet"
            >
              ⊕ NY SNIPPET
            </button>
          </div>
        }
      >
        <div className="overflow-x-auto" data-testid="table-snippets">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-200">
                <th className="py-2 pr-3 font-medium">Snippet</th>
                <th className="py-2 px-3 font-medium">Type</th>
                <th className="py-2 px-3 font-medium">ID</th>
                <th className="py-2 px-3 font-medium">Sider</th>
                <th className="py-2 px-3 font-medium">Hendelser 24t</th>
                <th className="py-2 px-3 font-medium">Sist sett</th>
                <th className="py-2 px-3 font-medium">Status</th>
                <th className="py-2 pl-3 font-medium text-right">Handling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/50" data-testid={`row-snippet-${s.id}`}>
                  <td className="py-3 pr-3">
                    <div className="flex items-center gap-2.5">
                      <SnippetMark s={s} />
                      <div>
                        <div className="font-medium text-slate-900" data-testid={`text-navn-${s.id}`}>{s.navn}</div>
                        <div className="text-[11px] text-slate-500">{s.formaal}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-slate-600" data-testid={`text-type-${s.id}`}>{s.type}</td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-700" data-testid={`text-id-${s.id}`}>{s.snippetId}</td>
                  <td className="py-3 px-3 text-slate-600" data-testid={`text-sider-${s.id}`}>{s.sider}</td>
                  <td className="py-3 px-3 font-medium text-slate-900" data-testid={`text-hendelser-${s.id}`}>{s.hendelser24}</td>
                  <td className="py-3 px-3 text-slate-500" data-testid={`text-sistsett-${s.id}`}>{s.sistSett}</td>
                  <td className="py-3 px-3">
                    <StatusPill tone={statusPill[s.status]}>{statusLabel[s.status]}</StatusPill>
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <button
                      className="text-[11px] text-slate-700 border border-slate-200 rounded px-2 py-1 hover:bg-white"
                      data-testid={`btn-rediger-${s.id}`}
                    >
                      ✎ Rediger
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-empty">
              Ingen snippets matcher filteret.
            </div>
          )}
        </div>
      </Card>
    </NerveShell>
  );
}
