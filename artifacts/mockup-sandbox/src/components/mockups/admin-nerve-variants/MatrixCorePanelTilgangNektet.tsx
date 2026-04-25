import { NerveShell, NavSection, ACCENTS } from "./_shell";

const accent = ACCENTS.cyan;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "panel", label: "Sentralpanel", icon: <span>⌂</span>, dot: true, active: true },
    { id: "org",   label: "Organisasjon", icon: <span>◉</span> },
    { id: "team",  label: "Team & roller", icon: <span>◐</span> },
  ]},
  { label: "KONTROLL", items: [
    { id: "fakt",  label: "Fakturering",   icon: <span>$</span>, badge: "!" },
    { id: "audit", label: "Audit-logg",    icon: <span>≡</span> },
    { id: "ai",    label: "AI-policies",   icon: <span>◎</span> },
    { id: "api",   label: "API-nøkler",    icon: <span>⚙</span> },
  ]},
  { label: "SYSTEM", items: [
    { id: "varsler", label: "Varsler", icon: <span>!</span>, badge: 4 },
    { id: "innst",   label: "Innstillinger", icon: <span>⚙</span> },
  ]},
];

const tilgangsroller: { rolle: string; beskrivelse: string }[] = [
  { rolle: "admin",          beskrivelse: "Full tilgang til alle paneler" },
  { rolle: "owner",          beskrivelse: "Eier av organisasjonen" },
  { rolle: "viewer:billing", beskrivelse: "Lese-tilgang til Fakturering" },
];

export default function MatrixCorePanelTilgangNektet() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Sentralpanel", "Fakturering"]}
      pageTitle="Sentralpanel — Fakturering"
      pageSubtitle="Krever rolle: viewer:billing"
      nav={nav}
      accent={accent}
    >
      <div className="grid place-items-center py-8">
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-8 max-w-xl w-full text-center" data-testid="card-tilgang-nektet">
          <div className="mx-auto w-16 h-16 rounded-full bg-slate-200 grid place-items-center text-slate-500 text-3xl mb-5">◈</div>
          <div className="text-xl font-semibold text-slate-900" data-testid="text-tilgang-tittel">Tilgang nektet</div>
          <div className="text-sm text-slate-600 mt-2 leading-relaxed">
            Du har ikke tilgang til Fakturering-panelet. Du er logget inn som <span className="font-medium text-slate-800">Marius Olsen</span> (rolle: <span className="font-mono text-[12px] bg-slate-200 px-1.5 py-0.5 rounded">editor</span>).
          </div>

          <div className="mt-6 text-left bg-white border border-slate-200 rounded-md p-4">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Roller med tilgang</div>
            <ul className="space-y-2">
              {tilgangsroller.map((r, i) => (
                <li key={i} className="flex items-center justify-between text-[12px]" data-testid={`rolle-${r.rolle.replace(":", "-")}`}>
                  <span className="font-mono text-slate-800">{r.rolle}</span>
                  <span className="text-slate-500">{r.beskrivelse}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex justify-center gap-2 mt-6">
            <button className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-be-om-tilgang">Be om tilgang ✉</button>
            <button className="text-sm border border-slate-200 text-slate-700 rounded-md px-4 py-2 hover:bg-slate-50" data-testid="btn-tilbake-sentralpanel">Tilbake til Sentralpanel →</button>
          </div>

          <div className="mt-5 pt-5 border-t border-slate-200 text-[12px] text-slate-500" data-testid="text-kontakt-info">
            Spør <span className="font-medium text-slate-700">Silje Larsen (Daglig leder)</span> hvis du trenger tilgang.
          </div>
        </div>
      </div>
    </NerveShell>
  );
}
