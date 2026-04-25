import { useEscClose, StatusPill } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-16 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type AnmeldelseRecord = {
  id: string;
  rating: number;
  navn: string;
  verifisert: boolean;
  produkt: string;
  dato: string;
  tekst: string;
  ai: "Ren" | "Sjekk" | "Banneord";
};

const standardRecord: AnmeldelseRecord = {
  id: "0",
  rating: 5,
  navn: "Anna Bergersen",
  verifisert: true,
  produkt: "Self-Tan Mousse Light",
  dato: "for 2 t",
  tekst: "Endelig en selvbruning som ikke setter striper! Brukte den før jobb i går — fikk fem komplimenter på én dag.",
  ai: "Ren",
};

const aiCheckTone: Record<AnmeldelseRecord["ai"], { bg: string; fg: string; reason: string }> = {
  "Ren":      { bg: "bg-emerald-50", fg: "text-emerald-700", reason: "Ingen kjente risiko-ord. Sentiment positiv (0,92). Verifisert kjøp." },
  "Sjekk":    { bg: "bg-amber-50",   fg: "text-amber-700",   reason: "Inneholder produkt-kritikk som krever oppmerksomhet før publisering." },
  "Banneord": { bg: "bg-rose-50",    fg: "text-rose-700",    reason: "Inneholder banneord eller upassende språk. Anbefales avvist." },
};

const kundeOrdre = [
  { id: "RT-2812", produkt: "Self-Tan Mousse Light",  dato: "12. apr 2026" },
  { id: "RT-2614", produkt: "Tan Mitt Premium",       dato: "02. mar 2026" },
  { id: "RT-2487", produkt: "Bronze Glow Body Oil",   dato: "18. feb 2026" },
];

const tidligereAnmeldelser: { rating: number; produkt: string; dato: string }[] = [
  { rating: 5, produkt: "Tan Mitt Premium",     dato: "for 6 uker" },
  { rating: 4, produkt: "Bronze Glow Body Oil", dato: "for 9 uker" },
];

function fullSideUrl() {
  return `${import.meta.env.BASE_URL}preview/admin-nerve-variants/Anmeldelser`;
}

export function AnmeldelseDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: AnmeldelseRecord }) {
  useEscClose(onClose);
  const r: AnmeldelseRecord = record ?? standardRecord;
  const ai = aiCheckTone[r.ai];
  const fornavn = r.navn.split(" ")[0];
  const aiUtkast = r.ai === "Banneord"
    ? `Hei ${fornavn}! Takk for at du tok deg tid. Vi forstår at opplevelsen ikke ble som forventet og vil gjerne høre mer — vårt team tar kontakt direkte. Mvh Royal Tan`
    : `Hei ${fornavn}! Tusen takk for tilbakemeldingen — så fint å høre at du er fornøyd. Vi setter stor pris på at du tok deg tid til å dele opplevelsen. Mvh Royal Tan`;
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-anmeldelse-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-anmeldelse-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-anmeldelse-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-amber-500 tracking-tight" aria-label={`${r.rating} av 5 stjerner`}>
                {"★".repeat(r.rating)}<span className="text-slate-200">{"★".repeat(5 - r.rating)}</span>
              </span>
              <span className="text-base font-semibold text-slate-900" data-testid="text-anmelder-navn">{r.navn}</span>
              {r.verifisert && (
                <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">✓ VERIFISERT</span>
              )}
            </div>
            <div className="text-[12px] text-slate-500 mt-1">{r.produkt} · <span className="font-mono">{r.dato}</span></div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={fullSideUrl()}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-blue-600 hover:underline px-2 py-1"
              data-testid="link-apne-full-side"
            >
              Åpne full side ↗
            </a>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <div className={`rounded-md ${ai.bg} border border-slate-100 p-3`}>
            <div className="flex items-center justify-between">
              <span className={`text-[10px] font-semibold tracking-wider px-2 py-0.5 rounded bg-white ${ai.fg}`} data-testid="badge-ai-check">
                AI: {r.ai}
              </span>
              <span className="text-[10px] text-slate-500">analysert med Sonnet</span>
            </div>
            <p className={`text-[12px] mt-1.5 ${ai.fg}`} data-testid="text-ai-reason">{ai.reason}</p>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Anmeldelse</div>
            <p className="text-[13px] text-slate-700 leading-relaxed bg-slate-50 border border-slate-100 rounded-md p-3" data-testid="text-anmeldelse">{r.tekst}</p>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Kunde</div>
            <div className="rounded-md border border-slate-200 p-3 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Status</div>
                <div className="text-sm font-semibold text-slate-800 mt-0.5">VIP</div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Ordre</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums mt-0.5">12</div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-slate-500 uppercase">Snitt rating</div>
                <div className="text-sm font-semibold text-amber-500 mt-0.5">4,7 ★</div>
              </div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Siste ordre</div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {kundeOrdre.map((o, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2 text-[12px]" data-testid={`row-ordre-${o.id}`}>
                  <span className="font-mono text-slate-700">{o.id}</span>
                  <span className="text-slate-700 truncate flex-1 mx-3 text-right">{o.produkt}</span>
                  <span className="text-slate-500 tabular-nums">{o.dato}</span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Tidligere anmeldelser</div>
            <ul className="space-y-1.5">
              {tidligereAnmeldelser.map((a, i) => (
                <li key={i} className="flex items-center justify-between text-[12px] px-3 py-2 border border-slate-100 rounded-md" data-testid={`row-tidligere-${i}`}>
                  <span className="text-amber-500">{"★".repeat(a.rating)}<span className="text-slate-200">{"★".repeat(5 - a.rating)}</span></span>
                  <span className="text-slate-700 truncate flex-1 mx-3">{a.produkt}</span>
                  <span className="text-slate-500">{a.dato}</span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">AI-utkast svar</div>
              <span className="text-[10px] text-slate-400">Sonnet · varm tone</span>
            </div>
            <textarea
              rows={4}
              defaultValue={aiUtkast}
              className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              data-testid="textarea-svar"
            />
            <div className="flex items-center justify-between mt-2">
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span>SLA-svar</span>
                <StatusPill tone="ok">Innen 18 t</StatusPill>
              </div>
              <button className="text-[11px] text-slate-500 hover:text-slate-800" data-testid="btn-regenerer-svar">↻ Regenerer</button>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-avvis-drawer">✕ Avvis</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid="btn-godkjenn-drawer">✓ Godkjenn</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-send-svar-drawer">Send svar</button>
        </div>
      </div>
    </div>
  );
}

export default function AnmeldelseDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <AnmeldelseDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
