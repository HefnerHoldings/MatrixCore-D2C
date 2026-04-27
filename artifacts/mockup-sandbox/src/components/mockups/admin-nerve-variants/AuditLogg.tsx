import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, NavSection } from "./_shell";

const accent = ACCENTS.cyan;

const nav: NavSection[] = [
  { label: "MATRIXCORE", items: [
    { id: "start", label: "Start", icon: <span>⌂</span>, dot: true },
    { id: "sok", label: "Global søk", icon: <span>⌕</span> },
    { id: "varsler", label: "Varsler", icon: <span>◔</span>, badge: 7 },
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
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span>, active: true },
  ]},
];

const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "Audit-logg";

type Sev = "info" | "warn" | "crit";
type Kategori = "Innlogging" | "Endring" | "Sletting" | "AI-handling" | "Tilgang";

type Hendelse = {
  tid: string;
  bruker: string;
  initialer: string;
  farge: string;
  handling: string;
  kategori: Kategori;
  sev: Sev;
  diff?: { for: string; etter: string };
  ip: string;
};

const hendelser: Hendelse[] = [
  { tid: "24.04.2026 14:23:11", bruker: "Marius Olsen",     initialer: "MO", farge: "#7C3AED", handling: "Endret pris på 'Self-Tan Mousse Light'", kategori: "Endring",     sev: "info", diff: { for: "kr 489", etter: "kr 539" }, ip: "85.166.42.18" },
  { tid: "24.04.2026 13:58:42", bruker: "Anna Bergersen",   initialer: "AB", farge: "#DB2777", handling: "Godkjente AI-generert artikkel 'Sommerguide 2026'", kategori: "AI-handling", sev: "info", ip: "85.166.42.18" },
  { tid: "24.04.2026 13:32:08", bruker: "Henrik Vatn",      initialer: "HV", farge: "#059669", handling: "Eksporterte ordre-data (CSV, 1 248 rader)", kategori: "Tilgang",       sev: "info", ip: "85.166.42.18" },
  { tid: "24.04.2026 12:14:55", bruker: "Solveig Eide",     initialer: "SE", farge: "#F59E0B", handling: "Pauset automatiserings-regel 'Pause sliten annonse'", kategori: "Endring", sev: "warn", diff: { for: "På", etter: "Av" }, ip: "85.166.42.18" },
  { tid: "24.04.2026 11:48:22", bruker: "Silje Larsen",     initialer: "SL", farge: "#0891B2", handling: "Sendte faktura FAK-2026-04 (kr 19 240)", kategori: "Endring",        sev: "info", ip: "85.166.42.18" },
  { tid: "24.04.2026 10:22:09", bruker: "Marius Olsen",     initialer: "MO", farge: "#7C3AED", handling: "Slettet utgått abonnement-bruker 'lars@example.com'", kategori: "Sletting", sev: "warn", ip: "85.166.42.18" },
  { tid: "24.04.2026 09:14:38", bruker: "Anna Bergersen",   initialer: "AB", farge: "#DB2777", handling: "Godkjente refusjon ordre #4881 (kr 489)", kategori: "Endring",        sev: "info", ip: "85.166.42.18" },
  { tid: "24.04.2026 08:42:11", bruker: "Ukjent IP",        initialer: "??", farge: "#71717A", handling: "Innloggings-forsøk feilet (ukjent enhet)", kategori: "Innlogging",     sev: "crit", ip: "192.0.2.74" },
  { tid: "24.04.2026 08:18:55", bruker: "Silje Larsen",     initialer: "SL", farge: "#0891B2", handling: "La til nytt teammedlem 'Petter Vang'", kategori: "Tilgang",            sev: "info", ip: "85.166.42.18" },
  { tid: "23.04.2026 22:08:14", bruker: "Henrik Vatn",      initialer: "HV", farge: "#059669", handling: "Slettet 142 utløpte AI-genereringer (eldre enn 90d)", kategori: "Sletting", sev: "warn", ip: "85.166.42.18" },
  { tid: "23.04.2026 18:32:09", bruker: "Marius Olsen",     initialer: "MO", farge: "#7C3AED", handling: "Endret bestilling-status #4878 til 'Sendt'", kategori: "Endring",      sev: "info", diff: { for: "Behandles", etter: "Sendt" }, ip: "85.166.42.18" },
  { tid: "23.04.2026 16:14:22", bruker: "Solveig Eide",     initialer: "SE", farge: "#F59E0B", handling: "Genererte 12 produkt-tekster med AI (Bronze Glow Drops)", kategori: "AI-handling", sev: "info", ip: "85.166.42.18" },
  { tid: "23.04.2026 14:48:11", bruker: "Anna Bergersen",   initialer: "AB", farge: "#DB2777", handling: "Logget inn (MFA bekreftet)", kategori: "Innlogging",                  sev: "info", ip: "85.166.42.18" },
  { tid: "23.04.2026 11:22:48", bruker: "Henrik Vatn",      initialer: "HV", farge: "#059669", handling: "Endret rolle for 'Solveig Eide' fra Lese til Redaktør", kategori: "Tilgang", sev: "warn", diff: { for: "Lese", etter: "Redaktør" }, ip: "85.166.42.18" },
];

const kategorier: Kategori[] = ["Innlogging", "Endring", "Sletting", "AI-handling", "Tilgang"];

const sevLabel: Record<Sev, string> = { info: "Info", warn: "Advarsel", crit: "Kritisk" };

const kategoriBadge: Record<Kategori, string> = {
  "Innlogging": "bg-blue-50 text-blue-700",
  "Endring":     "bg-cyan-50 text-cyan-700",
  "Sletting":    "bg-rose-50 text-rose-700",
  "AI-handling": "bg-violet-50 text-violet-700",
  "Tilgang":     "bg-emerald-50 text-emerald-700",
};

const kategoriBars   = [128, 612, 84, 312, 112];
const kategoriLabels = ["Innlogg.", "Endring", "Sletting", "AI", "Tilgang"];

const brukerListe = ["Silje Larsen", "Marius Olsen", "Anna Bergersen", "Henrik Vatn", "Solveig Eide"];

export default function AuditLogg() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Audit-logg"]}
      pageTitle="Audit-logg"
      pageSubtitle="Komplett spor av hendelser på tvers av alle 4 hubs — bruker- og AI-handlinger"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-audit">↧ Eksporter (CSV)</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-audit-rules">⚙ Regler & retensjon</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Audit-logg</div>
        <div className="text-sm text-slate-500 mt-0.5">1 248 hendelser siste 7 dager · 8 kritiske · retensjon 90 dager</div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {tabs.map((t) => {
            const active = t === activeTab;
            return (
              <button
                key={t}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="HENDELSER 7d"      value="1 248" sub="snitt 178/døgn" delta="+8% vs forrige uke" deltaTone="up"   icon="≡" />
        <KpiCard accent={accent} label="BRUKER-AKSJONER"   value="924"   sub="74% av total"   delta="+12 vs forrige uke" deltaTone="up"   icon="◉" />
        <KpiCard accent={accent} label="AI-AKSJONER"       value="312"   sub="25% av total"   delta="+38 vs forrige uke" deltaTone="up"   icon="◇" />
        <KpiCard accent={accent} label="KRITISKE 7d"       value="8"     sub="2 trenger gjennomgang" delta="+2 vs forrige uke" deltaTone="down" icon="!" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk",  label: "KRITISK · INNLOGGING", text: "Mistenkelig innlogging fra ny IP (192.0.2.74) kl. 08:42 — feilede forsøk × 3", sub: "Geo-lookup tyder på Litauen. Anbefalt: blokker IP og krev MFA-reset for berørte brukere." },
          { tone: "advarsel", label: "ADVARSEL · SLETTING",  text: "Henrik Vatn slettet 142 AI-genereringer på én gang (uvanlig stor batch)",     sub: "Innenfor regelens rammer (eldre enn 90d), men bekreft at det var planlagt rydding." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Filter" subtitle="Begrens hendelses-strømmen" className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Søk</label>
              <input
                type="text"
                placeholder="Søk i handling…"
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                data-testid="input-audit-search"
              />
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Dato-range</label>
              <div className="flex items-center gap-2">
                <input type="date" defaultValue="2026-04-17" className="flex-1 text-[11px] border border-slate-200 rounded-md px-2 py-1.5" data-testid="input-audit-date-from" />
                <span className="text-slate-400 text-xs">→</span>
                <input type="date" defaultValue="2026-04-24" className="flex-1 text-[11px] border border-slate-200 rounded-md px-2 py-1.5" data-testid="input-audit-date-to" />
              </div>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Bruker</label>
              <div className="border border-slate-200 rounded-md max-h-32 overflow-y-auto p-2 space-y-1">
                {brukerListe.map((b, i) => (
                  <label key={i} className="flex items-center gap-2 text-[12px] text-slate-700" data-testid={`filter-user-${i}`}>
                    <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid={`checkbox-filter-user-${i}`} />
                    <span>{b}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Kategori</label>
              <div className="space-y-1">
                {kategorier.map((k, i) => (
                  <label key={i} className="flex items-center gap-2 text-[12px] text-slate-700" data-testid={`filter-kategori-${i}`}>
                    <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid={`checkbox-filter-kategori-${i}`} />
                    <span>{k}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Alvorlighet</label>
              <div className="space-y-1">
                {(["info", "warn", "crit"] as Sev[]).map((s, i) => (
                  <label key={i} className="flex items-center gap-2 text-[12px] text-slate-700" data-testid={`filter-sev-${s}`}>
                    <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid={`checkbox-filter-sev-${s}`} />
                    <span>{sevLabel[s]}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="border-t border-slate-100 pt-3">
              <label className="flex items-center justify-between text-[12px] text-slate-700" data-testid="filter-only-mine">
                <span>Kun mine handlinger</span>
                <input type="checkbox" className="rounded border-slate-300" data-testid="checkbox-only-mine" />
              </label>
            </div>
          </div>
        </Card>

        <Card title="Hendelses-strøm" subtitle="14 av 1 248 hendelser · sortert etter nyeste først" className="col-span-9"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-load-more-audit">Last 50 flere →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {hendelser.map((h, i) => (
              <li key={i} className="py-3 flex items-start gap-3" data-testid={`audit-row-${i}`}>
                <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap w-32 mt-1">{h.tid}</div>
                <div
                  className="w-7 h-7 rounded-full grid place-items-center text-white text-[10px] font-semibold shrink-0"
                  style={{ background: h.farge }}
                >
                  {h.initialer}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-sm font-medium text-slate-800">{h.bruker}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${kategoriBadge[h.kategori]}`}>{h.kategori}</span>
                    <StatusPill tone={h.sev === "crit" ? "crit" : h.sev === "warn" ? "warn" : "info"}>{sevLabel[h.sev]}</StatusPill>
                  </div>
                  <div className="text-[12px] text-slate-700">{h.handling}</div>
                  {h.diff && (
                    <div className="mt-1.5 inline-flex items-center gap-2 text-[10px] font-mono bg-slate-50 border border-slate-100 rounded px-2 py-1">
                      <span className="text-rose-600 line-through">{h.diff.for}</span>
                      <span className="text-slate-400">→</span>
                      <span className="text-emerald-600">{h.diff.etter}</span>
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0 flex flex-col items-end gap-1">
                  <span className="text-[10px] font-mono text-slate-400">{h.ip}</span>
                  <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-audit-detail-${i}`}>Vis detaljer →</button>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Hendelser per kategori" subtitle="Siste 7 dager — 1 248 hendelser totalt" className="col-span-12">
          <Bars data={kategoriBars} color={accent.hex} labels={kategoriLabels} height={180} highlight={1} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Topp: <span className="font-semibold text-slate-800">Endring — 612 hendelser</span></div>
            <div>AI-handlinger: <span className="font-semibold text-slate-800">312</span></div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
