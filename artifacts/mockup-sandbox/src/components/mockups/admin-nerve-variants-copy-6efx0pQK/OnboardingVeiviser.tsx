type StepState = "done" | "active" | "todo";
const steps: { id: number; label: string; glyph: string; state: StepState }[] = [
  { id: 1, label: "Koble Shopify",       glyph: "●", state: "active" },
  { id: 2, label: "Importer produkter",  glyph: "◯", state: "todo"   },
  { id: 3, label: "Sett brand",          glyph: "◯", state: "todo"   },
  { id: 4, label: "Inviter team",        glyph: "◯", state: "todo"   },
];

export default function OnboardingVeiviser() {
  return (
    <div className="min-h-screen flex bg-white" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <aside className="w-[320px] shrink-0 bg-slate-50 border-r border-slate-200 flex flex-col">
        <div className="px-6 py-6 border-b border-slate-200 flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-md bg-slate-900 text-white grid place-items-center text-sm" aria-hidden>◧</span>
          <div>
            <div className="text-[13px] font-semibold text-slate-900">Ditt Produkt</div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase">Onboarding</div>
          </div>
        </div>
        <nav className="flex-1 px-4 py-6 space-y-1.5">
          {(steps ?? []).map((s) => {
            const active = s.state === "active";
            const done = s.state === "done";
            return (
              <button
                key={s.id}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-left text-sm transition ${
                  active ? "bg-white border border-slate-200 shadow-sm font-semibold text-slate-900"
                  : done ? "text-slate-700 hover:bg-white"
                  : "text-slate-500 hover:bg-white"
                }`}
                data-testid={`step-${s.id}`}
              >
                <span className={`w-6 h-6 rounded-full grid place-items-center text-[11px] ${
                  done ? "bg-emerald-100 text-emerald-700"
                  : active ? "bg-slate-900 text-white"
                  : "bg-slate-200 text-slate-400"
                }`}>{s.glyph}</span>
                <span className="flex-1">{s.label}</span>
                <span className="text-[10px] tabular-nums text-slate-400">Steg {s.id}</span>
              </button>
            );
          })}
        </nav>
        <div className="px-6 py-4 border-t border-slate-200 text-[10px] tracking-wider text-slate-400 uppercase">matrixCORE 4.2.1</div>
      </aside>

      <main className="flex-1 flex flex-col">
        <div className="flex-1 max-w-[640px] w-full mx-auto px-10 py-12">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase">Steg 1 av 4</div>
          <h1 className="text-[28px] font-semibold text-slate-900 mt-1" data-testid="text-step-title">Koble Shopify-butikken din</h1>
          <p className="text-sm text-slate-500 mt-2 leading-relaxed">
            Vi henter produkter, ordre og kunder direkte fra Shopify. Du finner Admin-API-token under
            <span className="font-mono"> Apps {"→"} Develop apps</span> i din Shopify-konto.
          </p>

          <div className="mt-6">
            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
              <span>Fremdrift</span>
              <span className="tabular-nums">25 %</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-slate-900" style={{ width: "25%" }} />
            </div>
          </div>

          <div className="mt-8 space-y-5">
            <div>
              <label className="text-[12px] font-medium text-slate-700">Shopify-domene</label>
              <input
                type="text"
                defaultValue="royal-tan.myshopify.com"
                className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-slate-900"
                data-testid="input-shopify-domene"
              />
              <div className="text-[11px] text-slate-500 mt-1">Bruk fullt myshopify.com-domene — ikke det offentlige.</div>
            </div>

            <div>
              <label className="text-[12px] font-medium text-slate-700">Admin-API-token</label>
              <input
                type="password"
                defaultValue="EKSEMPEL-TOKEN-IKKE-EKTE"
                className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-slate-900"
                data-testid="input-admin-token"
              />
              <div className="text-[11px] text-slate-500 mt-1">Lim inn Admin-API-token fra Shopify-appen din.</div>
            </div>

            <div>
              <label className="text-[12px] font-medium text-slate-700">Webhook-URL</label>
              <input
                type="text"
                readOnly
                value="https://api.royal-tan.no/webhooks/shopify-orders-create"
                className="mt-1.5 w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 font-mono bg-slate-50 text-slate-600"
                data-testid="input-webhook-url"
              />
              <div className="text-[11px] text-slate-500 mt-1">Kopier denne inn i Shopify under Notifications {"→"} Webhooks.</div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button className="text-sm border border-slate-300 rounded-md px-3.5 py-2 hover:bg-slate-50" data-testid="btn-test-tilkobling">Test tilkobling</button>
              <div className="flex items-center gap-2 text-[12px] text-emerald-700" data-testid="status-tilkobling">
                <span className="w-5 h-5 rounded-full bg-emerald-100 grid place-items-center text-[10px]">✓</span>
                <span>Tilkoblet — fant <span className="font-semibold tabular-nums">1 600</span> produkter, <span className="font-semibold tabular-nums">248</span> ordre</span>
              </div>
            </div>
          </div>
        </div>

        <footer className="border-t border-slate-200 bg-white">
          <div className="max-w-[640px] mx-auto px-10 py-4 flex items-center justify-between">
            <button className="text-[12px] text-slate-500 hover:text-slate-800 hover:underline" data-testid="link-hopp-over">Hopp over for nå</button>
            <div className="flex items-center gap-2">
              <button className="text-sm border border-slate-200 rounded-md px-3.5 py-2 hover:bg-slate-50" data-testid="btn-tilbake">Tilbake</button>
              <button className="text-sm bg-slate-900 text-white rounded-md px-4 py-2 hover:bg-black" data-testid="btn-neste">Neste — Importer produkter {"→"}</button>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
