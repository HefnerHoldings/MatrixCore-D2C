import { useEmailTemplates } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";

type Node = {
  id: string;
  ikon: string;
  type: string;
  navn: string;
  stats?: string;
  selected?: boolean;
};

const Connector = () => (
  <div className="flex justify-center" aria-hidden>
    <div className="w-px h-6 bg-slate-300" />
  </div>
);

function NodeCard({ n }: { n: Node }) {
  return (
    <div
      className={`bg-white border rounded-lg px-4 py-3 w-72 ${n.selected ? "border-violet-500 ring-2 ring-violet-200" : "border-slate-200"}`}
      data-testid={`node-${n.id}`}
    >
      <div className="flex items-center gap-2">
        <span className="inline-grid place-items-center w-7 h-7 rounded-md bg-slate-100 text-slate-700 text-sm">{n.ikon}</span>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">{n.type}</div>
          <div className="text-[13px] font-medium text-slate-800 truncate">{n.navn}</div>
        </div>
      </div>
      {n.stats && <div className="text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">{n.stats}</div>}
    </div>
  );
}

export default function EpostFlowBygger() {
  const templates = useEmailTemplates();
  const { user } = useAdminMe();
  const avsenderDefault = user ? `${user.name} — ${user.email}` : "—";
  return (
    <div className="min-h-screen bg-slate-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button className="text-sm text-slate-600 hover:text-slate-900" data-testid="btn-tilbake-flows">Tilbake til Flows</button>
          <input
            type="text"
            defaultValue="Velkomst-flow for nye abonnenter"
            className="text-sm font-semibold text-slate-900 border border-transparent hover:border-slate-200 focus:border-slate-300 rounded px-2 py-1 focus:outline-none w-80"
            data-testid="input-flow-navn"
          />
          <span className="inline-flex items-center gap-1.5 text-[10px] tracking-wider font-semibold uppercase bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />Utkast
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-test-flow">Test flow</button>
          <button className="text-sm bg-emerald-600 text-white rounded-md px-3 py-1.5" data-testid="btn-aktiver-flow">Aktiver</button>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-0">
        <div className="col-span-9 p-8 min-h-[calc(100vh-57px)] bg-[radial-gradient(circle,_#e2e8f0_1px,_transparent_1px)] [background-size:24px_24px]">
          <div className="flex flex-col items-center space-y-0 max-w-3xl mx-auto">
            <NodeCard n={{ id: "trigger", ikon: "◉", type: "Trigger", navn: "Ny abonnent registrert" }} />
            <Connector />
            <NodeCard n={{ id: "epost-1", ikon: "✉", type: "E-post — valgt", navn: "Velkomst", stats: "Sendes umiddelbart — åpne 78 % — klikk 24 %", selected: true }} />
            <Connector />
            <NodeCard n={{ id: "vent-1", ikon: "◐", type: "Vent", navn: "Vent 2 dager" }} />
            <Connector />
            <NodeCard n={{ id: "epost-2", ikon: "✉", type: "E-post", navn: "Tips for første bruning", stats: "Sendes dag 2 — åpne 64 % — klikk 19 %" }} />
            <Connector />
            <NodeCard n={{ id: "split", ikon: "◔", type: "Avgreining ◇", navn: "Har kjøpt?" }} />

            <div className="flex justify-center w-full mt-2" aria-hidden>
              <div className="relative w-72 h-6">
                <div className="absolute left-1/2 top-0 w-px h-3 bg-slate-300" />
                <div className="absolute left-[18%] right-[18%] top-3 h-px bg-slate-300" />
                <div className="absolute left-[18%] top-3 w-px h-3 bg-slate-300" />
                <div className="absolute right-[18%] top-3 w-px h-3 bg-slate-300" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-12 w-full max-w-2xl">
              <div className="flex flex-col items-center space-y-2">
                <span className="text-[10px] font-semibold tracking-wider text-emerald-700 uppercase bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">Ja</span>
                <NodeCard n={{ id: "tagg-kjoper", ikon: "★", type: "Tagg", navn: "Tagg: Ny kjøper" }} />
              </div>
              <div className="flex flex-col items-center space-y-2">
                <span className="text-[10px] font-semibold tracking-wider text-amber-700 uppercase bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">Nei</span>
                <NodeCard n={{ id: "epost-3", ikon: "✉", type: "E-post", navn: "Påminnelse + 10 % rabatt" }} />
              </div>
            </div>
          </div>
        </div>

        <aside className="col-span-3 border-l border-slate-200 bg-white p-5 space-y-4 min-h-[calc(100vh-57px)]">
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-grid place-items-center w-7 h-7 rounded-md bg-violet-100 text-violet-700 text-sm">✉</span>
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">Valgt node</div>
              <div className="text-sm font-semibold text-slate-900">E-post 1: Velkomst</div>
            </div>
          </div>

          <div>
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">Emne</label>
            <input
              type="text"
              defaultValue="Velkommen til Royal Tan, Anna ★"
              className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
              data-testid="input-emne"
            />
          </div>
          <div>
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">Avsender</label>
            <input
              type="text"
              defaultValue={avsenderDefault}
              key={avsenderDefault}
              className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
              data-testid="input-avsender"
            />
          </div>
          <div>
            <label className="text-[10px] tracking-wider text-slate-500 uppercase" htmlFor="select-mal">Mal</label>
            {templates.isLoading && (
              <div className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 text-slate-400" data-testid="text-mal-loading">
                Henter maler …
              </div>
            )}
            {templates.isError && (
              <div className="mt-1 w-full text-[12px] border border-rose-200 rounded-md px-2.5 py-1.5 bg-rose-50 text-rose-600" data-testid="text-mal-error">
                Kunne ikke hente e-post-maler.
              </div>
            )}
            {templates.isSuccess && templates.data.length === 0 && (
              <div className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 text-slate-500" data-testid="text-mal-empty">
                Ingen maler tilgjengelig ennå.
              </div>
            )}
            {templates.isSuccess && templates.data.length > 0 && (
              <select
                id="select-mal"
                className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 bg-white"
                defaultValue={templates.data[0]?.type}
                data-testid="select-mal"
              >
                {templates.data.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="text-[10px] tracking-wider text-slate-500 uppercase">Sendetid</label>
            <input
              type="text"
              defaultValue="Umiddelbart"
              className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5"
              data-testid="input-sendetid"
            />
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Ytelse siste 30d</div>
            <ul className="text-[11px] space-y-1">
              <li className="flex justify-between"><span className="text-slate-500">Sendt</span><span className="tabular-nums font-semibold text-slate-800">1 248</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Åpnerate</span><span className="tabular-nums font-semibold text-emerald-600">78 %</span></li>
              <li className="flex justify-between"><span className="text-slate-500">Klikkrate</span><span className="tabular-nums font-semibold text-emerald-600">24 %</span></li>
            </ul>
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-2">
            <button className="w-full text-[12px] bg-slate-900 text-white rounded-md py-2" data-testid="btn-legg-steg">Legg til steg ⊕</button>
            <button className="w-full text-[12px] border border-slate-200 text-rose-600 rounded-md py-2 hover:bg-rose-50" data-testid="btn-slett-valgt">Slett valgt</button>
          </div>
        </aside>
      </div>
    </div>
  );
}
