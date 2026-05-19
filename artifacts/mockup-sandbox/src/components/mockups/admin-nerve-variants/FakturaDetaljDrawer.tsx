import { Link } from "wouter";
import { useEscClose } from "./_shell";
import { formatHendelseTid, useFakturaHendelser } from "./fakturaHendelser";
import { useMockApiResource } from "@/lib/useMockApi";
// Task #2402 — typer, faktura-historikk og PDF-konstanter bor nå i en
// delt mock-modul. Drawer-en bruker `useMockApiResource("invoices", nr)`
// for å hente enkelt-fakturaen fra `/__mock-api/invoices/:nr` slik at
// sandbox-API-et er primær kilde, og faller tilbake til record-en som
// kommer inn via props/listen ved manglende svar.
import {
  fakturaer,
  fakturaerByNr,
  fakturaAvsender,
  fakturaBetaling,
  fakturaLinjerFor,
  fakturaMottaker,
  standardFakturaRecord,
  type FakturaBetalingsInfo,
  type FakturaLinje,
  type FakturaPart,
  type FakturaRecord,
} from "@/mock-data/invoices";

export {
  fakturaer,
  fakturaerByNr,
  fakturaAvsender,
  fakturaBetaling,
  fakturaLinjerFor,
  fakturaMottaker,
  standardFakturaRecord,
};
export type { FakturaBetalingsInfo, FakturaLinje, FakturaPart, FakturaRecord };

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}


const standardRecord = standardFakturaRecord;

const statusTone: Record<FakturaRecord["status"], string> = {
  ok: "text-emerald-600",
  warn: "text-amber-600",
  crit: "text-rose-600",
};

export function FakturaDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: FakturaRecord }) {
  useEscClose(onClose);
  const startRecord = record ?? standardRecord;
  // Task #2402 — sandbox-API som primær kilde; props/listen brukes som
  // synkron fallback inntil `/__mock-api/invoices/:nr` svarer.
  const apiState = useMockApiResource<FakturaRecord>("invoices", startRecord.nr);
  const r: FakturaRecord = apiState.status === "ready" ? apiState.data : startRecord;
  const hendelser = useFakturaHendelser(r.nr);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-faktura-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-faktura-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-faktura-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div>
            <div className="font-mono text-base font-semibold text-slate-900" data-testid="text-faktura-nr">{r.nr}</div>
            <div className={`text-[12px] mt-1 ${statusTone[r.status]}`}>{r.statusLabel} · forfall {r.forfall}</div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Beløp</div>
            <div className="text-[28px] font-semibold text-slate-900 tabular-nums" data-testid="text-faktura-belop">{r.belop}</div>
          </section>

          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Periode</div>
              <div className="text-[13px] text-slate-700">{r.periode}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Forfall</div>
              <div className="text-[13px] text-slate-700 font-mono">{r.forfall}</div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Linjer</div>
            <ul className="text-[12px] divide-y divide-slate-100 border border-slate-100 rounded-md">
              {fakturaLinjerFor(r).map((l, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2" data-testid={`row-fakturalinje-${i}`}>
                  <span className="text-slate-600">{l.beskrivelse}</span>
                  <span className="font-semibold tabular-nums text-slate-800">{l.sum}</span>
                </li>
              ))}
            </ul>
          </section>

          <section data-testid="section-hendelser">
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">Hendelser</div>
              <div className="text-[10px] text-slate-400 tabular-nums">{hendelser.length} oppføring{hendelser.length === 1 ? "" : "er"}</div>
            </div>
            {hendelser.length === 0 ? (
              <div className="text-[12px] text-slate-500 border border-dashed border-slate-200 rounded-md px-3 py-3 bg-slate-50/60" data-testid="text-hendelser-tom">
                Ingen hendelser registrert ennå.
              </div>
            ) : (
              <ul className="text-[12px] divide-y divide-slate-100 border border-slate-100 rounded-md">
                {(hendelser ?? []).map((h, i) => (
                  <li key={h.id} className="flex items-start gap-3 px-3 py-2.5" data-testid={`drawer-hendelse-${i}`}>
                    <span className="w-5 h-5 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center text-[11px] shrink-0 mt-0.5" aria-hidden>✓</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-slate-800">{h.tekst}</div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">{formatHendelseTid(h.tidspunkt)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <Link
            href={`/admin/p/FakturaPdfMal?nr=${encodeURIComponent(r.nr)}`}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700"
            data-testid="btn-last-pdf-drawer"
          >
            ↧ PDF
          </Link>
          <button className="text-sm bg-cyan-600 text-white rounded-md px-3 py-1.5 hover:bg-cyan-700" data-testid="btn-betal-faktura">Betal nå</button>
        </div>
      </div>
    </div>
  );
}

export default function FakturaDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <FakturaDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
