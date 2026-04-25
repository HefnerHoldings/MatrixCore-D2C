import { useEscClose } from "./_shell";
import { useMockApiResource } from "@/lib/useMockApi";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-48 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Kpi = { label: string; verdi: string };
type RawTag = { navn: string; tone: string };
type Tag = { navn: string; tone: string };
type Ordre = { id: string; dato: string; belop: string; status: string };
type Hendelse = { ikon: string; tekst: string; tid: string };
type Adresse = { gate: string; postnr: string; by: string; type: string };

type RawKundeDetalj = {
  kpiRader: Kpi[];
  tagger: RawTag[];
  ordrer: Ordre[];
  totalAntallOrdrer: number;
  interaksjoner: Hendelse[];
  adresse: Adresse;
};

type KundeDetalj = {
  kpiRader: Kpi[];
  tagger: Tag[];
  ordrer: Ordre[];
  totalAntallOrdrer: number;
  interaksjoner: Hendelse[];
  adresse: Adresse;
};

export type KundeRecord = {
  id: string;
  navn: string;
  initialer: string;
  segment?: string;
};

const standardRecord: KundeRecord = {
  id: "AB",
  navn: "Anna Bergersen",
  initialer: "AB",
  segment: "VIP",
};

const tagTone: Record<string, string> = {
  VIP:    "bg-amber-50 text-amber-700",
  Loyal:  "bg-emerald-50 text-emerald-700",
  Steady: "bg-cyan-50 text-cyan-700",
  Risiko: "bg-rose-50 text-rose-700",
  Tapt:   "bg-slate-100 text-slate-500",
  Ny:     "bg-blue-50 text-blue-700",
  violet: "bg-violet-50 text-violet-700",
  default: "bg-slate-100 text-slate-700",
};

function tonePill(toneKey: string) {
  return tagTone[toneKey] ?? tagTone.default;
}

function mapDetalj(raw: RawKundeDetalj): KundeDetalj {
  return {
    ...raw,
    tagger: raw.tagger.map((t) => ({ navn: t.navn, tone: tonePill(t.tone) })),
  };
}

function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`bg-slate-100 rounded animate-pulse ${className}`} />;
}

export function Kunde360DrawerOverlay({ onClose, record }: { onClose: () => void; record?: KundeRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const state = useMockApiResource<RawKundeDetalj>("customers", r.id, {
    refetchIntervalMs: 3000,
  });
  const detalj = state.status === "ready" ? mapDetalj(state.data) : null;
  const visteOrdrer = detalj?.ordrer.slice(0, 4) ?? [];

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kunde-360">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kunde-360" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-kunde-360">
        <div className="px-6 py-5 border-b border-slate-200">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-amber-100 grid place-items-center text-amber-700 text-base font-semibold" data-testid="text-kunde-initialer">{r.initialer}</div>
              <div>
                <div className="text-base font-semibold text-slate-900" data-testid="text-kunde-navn">{r.navn}</div>
                <div className="text-[12px] text-slate-500 mt-0.5">
                  Kunde-id: <span className="font-mono">{r.id}</span>{r.segment ? ` — ${r.segment}` : ""}
                </div>
              </div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>

          {detalj ? (
            <>
              <div className="grid grid-cols-4 gap-2 mt-4">
                {detalj.kpiRader.map((k, i) => (
                  <div key={i} className="rounded-md border border-slate-200 p-2.5" data-testid={`card-kpi-${i}`}>
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase">{k.label}</div>
                    <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">{k.verdi}</div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5 mt-3">
                {detalj.tagger.map((t, i) => (
                  <span key={i} className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${t.tone}`} data-testid={`tag-${t.navn.toLowerCase()}`}>
                    {t.navn}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-4 gap-2 mt-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-12 w-full" />
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          {state.status === "loading" && (
            <div className="space-y-3" data-testid="state-laster">
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-24 w-full" />
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-24 w-full" />
            </div>
          )}

          {state.status === "error" && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-700" data-testid="state-feil">
              <div className="font-medium">Kunne ikke hente kunde-data</div>
              <div className="text-[12px] mt-1 opacity-90">{state.message}</div>
            </div>
          )}

          {state.status === "empty" && (
            <div className="rounded-md border border-dashed border-slate-200 p-4 text-[13px] text-slate-500" data-testid="state-tom">
              Vi har ikke historikk for kunde-id <span className="font-mono">{r.id}</span> ennå.
              KPI-er, ordrer og interaksjoner dukker opp her så snart kunden har aktivitet i systemet.
            </div>
          )}

          {detalj && (
            <>
              <section>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">Siste {visteOrdrer.length} ordrer</div>
                  {detalj.totalAntallOrdrer > visteOrdrer.length && (
                    <button className="text-[11px] text-slate-600 hover:underline" data-testid="link-alle-ordrer">Se alle ({detalj.totalAntallOrdrer}) →</button>
                  )}
                </div>
                {visteOrdrer.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-ordrer-tom">
                    Ingen ordrer å vise for denne kunden ennå.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {visteOrdrer.map((o, i) => (
                      <li key={o.id} className="px-3 py-2.5 flex items-center justify-between" data-testid={`row-ordre-${i}`}>
                        <div>
                          <div className="text-sm font-mono text-slate-800">{o.id}</div>
                          <div className="text-[11px] text-slate-500">{o.dato} — {o.status}</div>
                        </div>
                        <div className="text-sm font-semibold tabular-nums">{o.belop}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Siste interaksjoner</div>
                {detalj.interaksjoner.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-interaksjoner-tom">
                    Ingen interaksjoner registrert.
                  </div>
                ) : (
                  <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
                    {detalj.interaksjoner.map((it, i) => (
                      <li key={i} className="relative" data-testid={`event-${i}`}>
                        <span className="absolute -left-[22px] top-0 w-4 h-4 rounded-full bg-slate-100 grid place-items-center text-[10px] text-slate-700">{it.ikon}</span>
                        <div className="text-sm text-slate-800">{it.tekst}</div>
                        <div className="text-[11px] text-slate-500">{it.tid}</div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Adresser</div>
                <div className="rounded-md border border-slate-200 p-3 text-sm leading-snug text-slate-700" data-testid="text-adresse">
                  <div className="font-medium text-slate-900">Levering</div>
                  <div>{detalj.adresse.gate}{detalj.adresse.postnr ? `, ${detalj.adresse.postnr} ${detalj.adresse.by}` : ""}</div>
                  <div className="text-[11px] text-slate-500 mt-1">{detalj.adresse.type}</div>
                </div>
              </section>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-epost">Send e-post ✉</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-merge-duplikater">Slå sammen duplikater</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
      </div>
    </div>
  );
}

export default function Kunde360Drawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <Kunde360DrawerOverlay onClose={() => {}} />
    </div>
  );
}
