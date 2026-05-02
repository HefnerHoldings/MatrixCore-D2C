import { ACCENTS } from "./_shell";
import { MockDataDisclaimer } from "./_states";

type Node = {
  id: string;
  ikon: string;
  type: string;
  navn: string;
  stats?: string;
  tone?: "neutral" | "ok" | "warn";
};

const VLine = ({ h = 24 }: { h?: number }) => (
  <div className="flex justify-center" aria-hidden>
    <div className="w-px bg-slate-300" style={{ height: h }} />
  </div>
);

function NodeCard({ n }: { n: Node }) {
  const toneCls =
    n.tone === "ok"   ? "border-emerald-200 bg-emerald-50/40" :
    n.tone === "warn" ? "border-amber-200 bg-amber-50/40" :
    "border-slate-200 bg-white";
  return (
    <div className={`border rounded-lg px-3 py-2.5 w-64 ${toneCls}`} data-testid={`node-${n.id}`}>
      <div className="flex items-center gap-2">
        <span className="inline-grid place-items-center w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-700 text-[13px]">{n.ikon}</span>
        <div className="flex-1 min-w-0">
          <div className="text-[9px] tracking-wider text-slate-500 uppercase">{n.type}</div>
          <div className="text-[12px] font-medium text-slate-800 truncate">{n.navn}</div>
        </div>
      </div>
      {n.stats && <div className="text-[10px] text-slate-500 mt-1.5 pt-1.5 border-t border-slate-100">{n.stats}</div>}
    </div>
  );
}

export default function AutomatiseringsBygger() {
  return (
    <div className="min-h-screen bg-slate-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button className="text-sm text-slate-600 hover:text-slate-900" data-testid="btn-tilbake-automatiseringer">Tilbake til Automatiseringer</button>
          <input
            type="text"
            defaultValue="Etter-kjøp anmeldelses-bro"
            className="text-sm font-semibold text-slate-900 border border-transparent hover:border-slate-200 focus:border-slate-300 rounded px-2 py-1 focus:outline-none w-72"
            data-testid="input-automatisering-navn"
          />
          <span className="inline-flex items-center gap-1.5 text-[10px] tracking-wider font-semibold uppercase bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />Utkast
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-forhandsvis">Forhåndsvis</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5" data-testid="btn-aktiver">Aktiver</button>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-0">
        <div className="col-span-9 p-8 min-h-[calc(100vh-57px)] bg-[radial-gradient(circle,_#e2e8f0_1px,_transparent_1px)] [background-size:24px_24px]">
          <div className="max-w-3xl mx-auto mb-6">
            <MockDataDisclaimer accent={ACCENTS.cyan}>
              Automatiserings-byggeren er en visuell prototype — det finnes ikke en flow-engine i denne backenden ennå.
            </MockDataDisclaimer>
          </div>
          <div className="flex flex-col items-center max-w-3xl mx-auto">
            <NodeCard n={{ id: "trigger",    ikon: "◉", type: "Trigger", navn: "Ordre opprettet" }} />
            <VLine />
            <NodeCard n={{ id: "vent-14",    ikon: "◐", type: "Vent",    navn: "Vent 14 dager" }} />
            <VLine />
            <NodeCard n={{ id: "sjekk-1",    ikon: "⌕", type: "Sjekk",   navn: "Anmeldelse skrevet?" }} />

            <div className="flex justify-center w-full mt-2" aria-hidden>
              <div className="relative w-[520px] h-6">
                <div className="absolute left-1/2 top-0 w-px h-3 bg-slate-300" />
                <div className="absolute left-[14%] right-[14%] top-3 h-px bg-slate-300" />
                <div className="absolute left-[14%] top-3 w-px h-3 bg-slate-300" />
                <div className="absolute right-[14%] top-3 w-px h-3 bg-slate-300" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-12 w-full max-w-[640px]">
              <div className="flex flex-col items-center space-y-2">
                <span className="text-[10px] font-semibold tracking-wider text-emerald-700 uppercase bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">Ja</span>
                <NodeCard n={{ id: "tagg-lojal", ikon: "★", type: "Tagg", navn: "Tagg «Lojal anmelder»", tone: "ok" }} />
              </div>

              <div className="flex flex-col items-center space-y-0">
                <span className="text-[10px] font-semibold tracking-wider text-amber-700 uppercase bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full mb-2">Nei</span>
                <NodeCard n={{ id: "epost-paminn", ikon: "✉", type: "Send + ⊕ rabatt", navn: "Påminnelse + rabatt 10 %", tone: "warn" }} />
                <VLine />
                <NodeCard n={{ id: "vent-5",    ikon: "◐", type: "Vent",   navn: "Vent 5 dager" }} />
                <VLine />
                <NodeCard n={{ id: "sjekk-2",   ikon: "⌕", type: "Sjekk",  navn: "Skrev nå?" }} />
                <div className="flex justify-center mt-2" aria-hidden>
                  <span className="text-[10px] font-semibold tracking-wider text-amber-700 uppercase bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">Nei</span>
                </div>
                <VLine h={12} />
                <NodeCard n={{ id: "tagg-stille", ikon: "★", type: "Tagg", navn: "Tagg «Stille kjøper»" }} />
              </div>
            </div>
          </div>
        </div>

        <aside className="col-span-3 border-l border-slate-200 bg-white p-5 space-y-4 min-h-[calc(100vh-57px)]">
          <div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase">Automatisering</div>
            <div className="text-sm font-semibold text-slate-900">Etter-kjøp anmeldelses-bro</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Eier: Silje Larsen — royal-tan.no</div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase">Stats siste 30d</div>
            <ul className="text-[11px] space-y-1.5">
              <li className="flex justify-between"><span className="text-slate-500">Utløst</span><span className="tabular-nums font-semibold text-slate-800" data-testid="text-stat-utlost">1 248</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Anmeldelser</span><span className="tabular-nums font-semibold text-emerald-600" data-testid="text-stat-anmeldelser">312</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Konverteringsrate</span><span className="tabular-nums font-semibold text-slate-800">25 %</span></li>
              <li className="flex justify-between"><span className="text-slate-500">ROI</span><span className="tabular-nums font-semibold text-emerald-600" data-testid="text-stat-roi">kr 18 400</span></li>
            </ul>
          </div>

          <div className="bg-amber-50/50 border border-amber-200 rounded-md p-3">
            <div className="text-[10px] tracking-wider text-amber-700 uppercase font-semibold mb-1">AI-anbefaling</div>
            <div className="text-[11px] text-slate-700">
              Flytt «Vent» fra 14 til 10 dager — testdata viser 18 % høyere svar-rate når påminnelse sendes tidligere.
            </div>
          </div>

          <div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Kanaler</div>
            <ul className="text-[11px] text-slate-700 space-y-1">
              <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />E-post — Resend</li>
              <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />SMS — Twilio</li>
              <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-slate-300" />Vipps push (av)</li>
            </ul>
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-2">
            <button className="w-full text-[12px] bg-slate-900 text-white rounded-md py-2" data-testid="btn-legg-node">Legg til ⊕</button>
            <button className="w-full text-[12px] border border-slate-200 text-rose-600 rounded-md py-2 hover:bg-rose-50" data-testid="btn-slett-node">Slett ✎</button>
          </div>
        </aside>
      </div>
    </div>
  );
}
