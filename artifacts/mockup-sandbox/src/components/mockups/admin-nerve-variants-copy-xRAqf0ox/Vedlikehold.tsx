type Step = { glyph: string; label: string; tone: "done" | "active" | "todo"; note?: string };

const steps: Step[] = [
  { glyph: "✓", label: "Database-migrasjon",   tone: "done"   },
  { glyph: "✓", label: "Cache-invalidering",   tone: "done"   },
  { glyph: "●", label: "Ordre-prosessering",   tone: "active", note: "pågår" },
  { glyph: "◯", label: "Sync-tjenester",       tone: "todo"   },
  { glyph: "◯", label: "Helsesjekk",           tone: "todo"   },
];

export default function Vedlikehold() {
  return (
    <div
      className="min-h-screen grid place-items-center px-4 py-10"
      style={{
        fontFamily: "Inter, system-ui, sans-serif",
        background: "linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)",
      }}
    >
      <div className="w-full max-w-[560px]">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm px-9 py-9">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-md bg-slate-900 text-white grid place-items-center text-base" aria-hidden>◧</span>
            <div>
              <div className="text-[12px] tracking-wider text-slate-500 uppercase">Ditt Produkt — MatrixCORE</div>
              <h1 className="text-[18px] font-semibold text-slate-900 flex items-center gap-2">
                Vi vedlikeholder systemet <span aria-hidden>⚙</span>
              </h1>
            </div>
          </div>

          <p className="text-sm text-slate-600 mt-4 leading-relaxed">
            Ditt Produkt Admin er midlertidig utilgjengelig mens vi oppgraderer ordre-prosesseringen.
            Nettbutikken og kundereisen er ikke påvirket.
          </p>

          <div className="mt-6 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Forventet ferdig</div>
              <div className="text-[13px] font-semibold text-slate-900 font-mono tabular-nums mt-1" data-testid="text-eta">25.04.2026 — 15:00</div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Pågått</div>
              <div className="text-[13px] font-semibold text-slate-900 font-mono tabular-nums mt-1" data-testid="text-pagatt">32 minutter</div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-3">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Igjen</div>
              <div className="text-[13px] font-semibold text-slate-900 font-mono tabular-nums mt-1" data-testid="text-igjen">ca 28 minutter</div>
            </div>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
              <span>Fremdrift</span>
              <span className="tabular-nums">53 %</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-slate-900" style={{ width: "53%" }} />
            </div>
          </div>

          <div className="mt-7">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Status</div>
            <ul className="border border-slate-200 rounded-md divide-y divide-slate-100">
              {(steps ?? []).map((s, i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2.5" data-testid={`status-step-${i}`}>
                  <span className={`w-6 h-6 rounded-full grid place-items-center text-[11px] ${
                    s.tone === "done" ? "bg-emerald-100 text-emerald-700"
                    : s.tone === "active" ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-400"
                  }`}>{s.glyph}</span>
                  <span className={`text-sm flex-1 ${s.tone === "todo" ? "text-slate-500" : "text-slate-800"}`}>{s.label}</span>
                  {s.note && <span className="text-[11px] text-amber-600 font-medium">{s.note}</span>}
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-7 flex items-center justify-between">
            <button className="text-[12px] text-slate-600 hover:text-slate-900 hover:underline" data-testid="link-status-side">
              Status-side →
            </button>
            <button className="text-sm bg-slate-900 hover:bg-black text-white rounded-md px-4 py-2 flex items-center gap-1.5" data-testid="btn-abonner-varsler">
              <span>Abonner på varsler</span>
              <span aria-hidden>✉</span>
            </button>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between text-[11px] text-slate-500">
          <div>Spørsmål? <span className="font-mono text-slate-700">hei@royal-tan.no</span></div>
          <div>Følg <span className="font-mono text-slate-700">@royaltan_status</span></div>
        </div>
      </div>
    </div>
  );
}
