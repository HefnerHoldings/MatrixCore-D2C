import { useEscClose } from "./_shell";

const verktoy = [
  { id: "b",  ikon: "B",  navn: "Bold" },
  { id: "i",  ikon: "I",  navn: "Italic" },
  { id: "u",  ikon: "U",  navn: "Underline" },
  { id: "h1", ikon: "H1", navn: "Tittel 1" },
  { id: "h2", ikon: "H2", navn: "Tittel 2" },
  { id: "lenke", ikon: "⊙", navn: "Lenke" },
  { id: "bilde", ikon: "▤", navn: "Bilde" },
  { id: "ai",   ikon: "✎", navn: "AI-skriv" },
];

const svakheter = [
  { tittel: "Mangler intern lenke",         sub: "Lenk til /produkter/self-tan-mousse-light",   alvor: "advarsel" },
  { tittel: "Bilde-alt for kort",           sub: "Hero-bildet har bare 14 tegn alt-tekst",       alvor: "info"     },
  { tittel: "Meta-beskrivelse for lang",    sub: "186 tegn — anbefalt under 160",                alvor: "advarsel" },
];

const alvorTone: Record<string, string> = {
  advarsel: "bg-amber-50 text-amber-700 border-amber-200",
  info:     "bg-blue-50 text-blue-700 border-blue-200",
};

export type ArtikkelRecord = {
  id: string;
  tittel: string;
  forfatter?: string;
  status?: string;
};

const standardRecord: ArtikkelRecord = {
  id: "Ny",
  tittel: "Slik velger du riktig sjattering for din hudtype",
  forfatter: "Solveig Eide",
  status: "Utkast",
};

function statusPillTone(status?: string) {
  switch (status) {
    case "Publisert":  return "bg-emerald-50 text-emerald-700";
    case "Til review": return "bg-amber-50 text-amber-700";
    case "Planlagt":   return "bg-blue-50 text-blue-700";
    case "Utkast":
    default:           return "bg-slate-100 text-slate-700";
  }
}

function EditorBody({ onClose, record }: { onClose: () => void; record?: ArtikkelRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col" style={{ fontFamily: "Inter, system-ui, sans-serif" }} data-testid="page-artikkel-editor">
      <header className="h-14 bg-white border-b border-slate-200 flex items-center px-4 gap-4">
        <button onClick={onClose} className="text-sm text-slate-600 hover:text-slate-900 flex items-center gap-2" data-testid="btn-tilbake">
          <span className="inline-block rotate-180 text-base">→</span>
          <span>Tilbake til Artikler</span>
        </button>
        <div className="flex-1 flex items-center gap-3 max-w-3xl">
          <input
            key={r.id}
            type="text"
            defaultValue={r.tittel}
            className="flex-1 text-base font-semibold text-slate-900 bg-transparent border-0 focus:outline-none focus:ring-0"
            data-testid="input-tittel"
          />
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${statusPillTone(r.status)}`} data-testid="status-utkast">{r.status ?? "Utkast"}</span>
          <span className="text-[11px] text-slate-500 flex items-center gap-1.5" data-testid="text-lagret">
            <span className="text-emerald-600">✓</span> Lagret 14:32
          </span>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <aside className="w-12 bg-white border-r border-slate-200 flex flex-col items-center py-4 gap-1.5">
          {verktoy.map((v) => (
            <button
              key={v.id}
              title={v.navn}
              className="w-8 h-8 grid place-items-center rounded text-[12px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              data-testid={`btn-tool-${v.id}`}
            >
              {v.ikon}
            </button>
          ))}
        </aside>

        <main className="flex-1 overflow-auto bg-slate-50">
          <div className="max-w-3xl mx-auto py-12 px-12 bg-white min-h-full shadow-sm border-x border-slate-200">
            <article className="prose prose-slate max-w-none">
              <p className="text-base text-slate-800 leading-relaxed">
                Self-Tan Mousse Light er bygget for nordisk hud — den lyseste sjatteringen i Royal Tan-serien.
                Mange tror at jo mørkere produkt, jo bedre resultat. Sannheten er det motsatte: starter du med
                Light, bygger du fargen i kontrollerte lag og unngår striper og oransje toner.
              </p>
              <p className="text-base text-slate-800 leading-relaxed mt-4">
                Slik finner du riktig sjattering: kjenner du på huden din etter en uke i sola? Hvis den blir
                rosa først, er du Type I–II — og bør holde deg til Light. Blir den brun raskt, er du
                Type III–IV, og kan trygt gå opp til Bronze Glow Drops eller Express Bronze Tan.
              </p>
              <p className="text-base text-slate-800 leading-relaxed mt-4">
                Vi anbefaler alltid å starte med en testflekk på innsiden av albuen 4 timer før første full
                påføring. Da ser du både hvordan fargen utvikler seg og om huden tåler formuleringen — selv
                om Royal Tan er parfymefri og dermatologisk testet.
              </p>
            </article>
          </div>
        </main>

        <aside className="w-[320px] bg-white border-l border-slate-200 overflow-auto p-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-3">Kvalitets-AI</div>
            <div className="flex items-center gap-4">
              <div className="relative w-16 h-16">
                <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90">
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="#e2e8f0" strokeWidth="3" />
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="#10b981" strokeWidth="3" strokeDasharray="84 100" strokeLinecap="round" />
                </svg>
                <div className="absolute inset-0 grid place-items-center text-base font-semibold text-slate-900 tabular-nums" data-testid="text-kvalitet-score">84</div>
              </div>
              <div className="flex-1">
                <div className="text-sm font-semibold text-emerald-700">God kvalitet</div>
                <div className="text-[11px] text-slate-500 mt-0.5">3 svakheter funnet — alle kan AI-fikses.</div>
              </div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Svakheter</div>
            <ul className="space-y-2">
              {svakheter.map((s, i) => (
                <li key={i} className={`rounded-md border p-3 ${alvorTone[s.alvor]}`} data-testid={`svakhet-${i}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{s.tittel}</div>
                      <div className="text-[11px] mt-0.5 opacity-80">{s.sub}</div>
                    </div>
                  </div>
                  <button className="mt-2 text-[11px] font-medium bg-white border border-slate-200 text-slate-800 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-fiks-ai-${i}`}>
                    ✎ Fiks med AI
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      <footer className="h-14 bg-white border-t border-slate-200 flex items-center justify-between px-4">
        <div className="text-[11px] text-slate-500" data-testid="text-redigert-av">Royal Tan — Innhold & SEO — Sist redigert av {r.forfatter ?? "Solveig Eide"}</div>
        <div className="flex items-center gap-2">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-forhandsvis">Forhåndsvis</button>
          <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-lagre-utkast">Lagre utkast</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-publiser">Publiser</button>
        </div>
      </footer>
    </div>
  );
}

export function ArtikkelEditorFullskjermOverlay({ onClose, record }: { onClose: () => void; record?: ArtikkelRecord }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-50" data-testid="overlay-artikkel-editor">
      <EditorBody onClose={onClose} record={record} />
    </div>
  );
}

export default function ArtikkelEditorFullskjerm() {
  return <EditorBody onClose={() => {}} />;
}
