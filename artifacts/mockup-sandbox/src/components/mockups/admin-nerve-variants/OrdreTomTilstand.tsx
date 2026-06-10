import { NerveShell, nettbutikkNav, Card, ACCENTS } from "./_shell";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("ordre");

const filtre: { label: string; verdi: string }[] = [
  { label: "Status",   verdi: "Ny" },
  { label: "Dato",     verdi: "Sist 7 dager" },
  { label: "Betaling", verdi: "Vipps" },
];

export default function OrdreTomTilstand() {
  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Ordre"]}
      pageTitle="Ordre"
      pageSubtitle="0 av 248 ordre matcher"
      nav={nav}
      accent={accent}
      headerActions={
        <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-ordre">+ Ny manuell ordre</button>
      }
    >
      <Card title="Filtre" subtitle="3 aktive filtre — fjern noen for å se flere ordre">
        <div className="flex flex-wrap gap-2">
          {(filtre ?? []).map((f, i) => (
            <button
              key={i}
              className={`text-[12px] px-3 py-1.5 rounded-full border ${accent.soft} ${accent.text} border-transparent flex items-center gap-2 font-medium`}
              data-testid={`chip-aktiv-filter-${(f.label ?? "").toLowerCase()}`}
            >
              <span className="text-slate-500 font-normal">{f.label}:</span> {f.verdi} ●
            </button>
          ))}
        </div>
      </Card>

      <div className="bg-white rounded-lg border border-slate-200 grid place-items-center text-center px-8" style={{ minHeight: "60vh" }}>
        <div className="max-w-md">
          <div className="mx-auto w-20 h-20 rounded-full bg-slate-100 grid place-items-center text-slate-400 text-3xl mb-5">✎</div>
          <div className="text-lg font-semibold text-slate-900" data-testid="text-tom-tilstand-tittel">Ingen ordre matcher dine filtre</div>
          <div className="text-sm text-slate-500 mt-2">Prøv å fjerne noen filtre eller endre datointervallet for å se flere ordre.</div>
          <div className="flex justify-center gap-2 mt-6">
            <button className="text-sm border border-slate-200 rounded-md px-4 py-2 hover:bg-slate-50" data-testid="btn-fjern-alle-filtre">Fjern alle filtre ↻</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-opprett-ordre">Opprett ordre manuelt ⊕</button>
          </div>
        </div>
      </div>
    </NerveShell>
  );
}
