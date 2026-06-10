import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useEscClose } from "./_shell";
import { loadOrderNotes, saveOrderNotes, nowHM, nowDateTime, nowTs } from "./_hubPersistence";
import { useMockApiResource } from "@/lib/useMockApi";
import { DemoRolleToggle, LaastForklaring, useDemoRolle } from "./_demoRolle";
// Task #2402 — typer, fallback og oversikts-record kommer fra den delte
// mock-modulen slik at alle variant-mappene viser samme data og
// `detaljerByOrdre` ikke lenger må vedlikeholdes inline (full detalj
// hentes nå utelukkende fra `/__mock-api/orders/:id`).
import {
  fallbackDetalj,
  ordreOversiktByOrdre,
  standardOrdreRecord,
  type Adresse,
  type Betaling,
  type Kontakt,
  type Linje,
  type OrdreDetalj,
  type OrdreRecord,
} from "@/mock-data/orders-detail";

export {
  fallbackDetalj,
  ordreOversiktByOrdre,
  standardOrdreRecord,
};
export type { Adresse, Betaling, Kontakt, Linje, OrdreDetalj, OrdreRecord };

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-64 bg-slate-200 rounded" />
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

type Tidssteg = { tid: string; tekst: string; ferdig: boolean };
type Notat = { tekst: string; av: string; tid: string; id?: string; endret?: string; ts?: number };

const standardRecord = standardOrdreRecord;

// Task #2402 — `ordreOversiktByOrdre`, `detaljerByOrdre` og `fallbackDetalj`
// bor nå i `@/mock-data/orders-detail` og re-eksporteres øverst i denne fila.
// Drawer-en henter full detalj fra `/__mock-api/orders/:id` via
// `useMockApiResource` (sandbox-API som primær kilde) og faller tilbake til
// `fallbackDetalj(r)` når API-svaret ikke er klart.

function statusToneClass(status?: string) {
  switch (status) {
    case "Ny":        return "bg-blue-50 text-blue-700";
    case "Behandles": return "bg-amber-50 text-amber-700";
    case "Sendt":     return "bg-emerald-50 text-emerald-700";
    case "Levert":    return "bg-slate-100 text-slate-700";
    case "Returnert": return "bg-rose-50 text-rose-700";
    case "Betalt":    return "bg-emerald-50 text-emerald-700";
    default:          return "bg-emerald-50 text-emerald-700";
  }
}

function initialer(navn: string) {
  return (navn ?? "")
    .split(" ")
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function hash(str: string) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}


export function OrdreDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: OrdreRecord }) {
  useEscClose(onClose);
  const r: OrdreRecord = record ?? standardRecord;
  const init = r.initialer ?? initialer(r.kunde);
  const tidLinje = r.tid ? `${r.tid} — Ditt Produkt AS` : `${standardRecord.tid} — Ditt Produkt AS`;

  const apiState = useMockApiResource<OrdreDetalj>("orders", r.id, {
    refetchIntervalMs: 3000,
  });
  const detalj: OrdreDetalj =
    apiState.status === "ready"
      ? apiState.data
      : fallbackDetalj(r);
  const refusjonNotat = r.status === "Returnert"
    ? "Refundert delvis — se RET-1042 for detaljer."
    : null;

  // Brukerlagrede notater per ordre-id (synkes mot serveren slik at andre
  // brukere ser samme notater når de åpner ordren).
  const NAVAERENDE_BRUKER = "Silje Larsen";
  const [demoRolle] = useDemoRolle();
  const ER_ADMIN = demoRolle === "admin";
  const [notater, setNotater] = useState<Notat[]>([]);
  const [utkast, setUtkast] = useState("");
  const [sistLagret, setSistLagret] = useState<string | null>(null);
  const [lagringsFeil, setLagringsFeil] = useState<string | null>(null);
  const [redigerer, setRedigerer] = useState<string | null>(null);
  const [redigerUtkast, setRedigerUtkast] = useState("");
  const [bekreftSlett, setBekreftSlett] = useState<string | null>(null);

  useEffect(() => {
    let avbrutt = false;
    const seed: Notat[] = (detalj.notater ?? []).map((n, i) => ({ ...n, id: `seed-${i}` }));
    setNotater(seed);
    setUtkast("");
    setSistLagret(null);
    setLagringsFeil(null);
    setRedigerer(null);
    setRedigerUtkast("");
    setBekreftSlett(null);
    loadOrderNotes(r.id).then((lagret) => {
      if (avbrutt) return;
      if (lagret && lagret.length > 0) {
        setNotater(lagret as Notat[]);
      } else {
        setNotater(seed);
      }
    });
    return () => {
      avbrutt = true;
    };
    // detalj.notater er stabil per r.id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id]);

  const persisterNotater = async (oppdatert: Notat[]): Promise<boolean> => {
    const ok = await saveOrderNotes(r.id, oppdatert);
    if (!ok) {
      setLagringsFeil("Kunne ikke lagre notat på server — prøv igjen.");
      return false;
    }
    setLagringsFeil(null);
    setNotater(oppdatert);
    setSistLagret(nowHM());
    return true;
  };

  const lagreNotat = async () => {
    const tekst = utkast.trim();
    if (!tekst) return;
    const nytt: Notat = {
      id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tekst,
      av: NAVAERENDE_BRUKER,
      tid: nowDateTime(),
      ts: nowTs(),
    };
    if (!(await persisterNotater([...notater, nytt]))) return;
    setUtkast("");
  };

  const startRediger = (id: string, tekst: string) => {
    setRedigerer(id);
    setRedigerUtkast(tekst);
    setBekreftSlett(null);
  };

  const avbrytRediger = () => {
    setRedigerer(null);
    setRedigerUtkast("");
  };

  const lagreRediger = async (id: string) => {
    const tekst = redigerUtkast.trim();
    if (!tekst) return;
    const oppdatert = (notater ?? []).map((n) =>
      n.id === id ? { ...n, tekst, endret: nowHM() } : n
    );
    if (!(await persisterNotater(oppdatert))) return;
    avbrytRediger();
  };

  const slettNotat = async (id: string) => {
    const oppdatert = notater.filter((n) => n.id !== id);
    if (!(await persisterNotater(oppdatert))) return;
    setBekreftSlett(null);
  };

  const kanRedigere = (n: Notat) => ER_ADMIN || n.av === NAVAERENDE_BRUKER;
  const tidslinjeNotater = notater.filter((n) => n.av === NAVAERENDE_BRUKER);

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-ordre-detalj">
      <DemoRolleToggle navaerendeBruker={NAVAERENDE_BRUKER} />
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-ordre-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-ordre-detalj">
        <div className="px-6 py-4 border-b border-slate-200">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <div className="text-base font-semibold text-slate-900 font-mono" data-testid="text-ordre-nr">Ordre {r.id}</div>
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${statusToneClass(r.status)}`} data-testid="status-ordre">{r.status ?? "Betalt"}</span>
              </div>
              <div className="text-[12px] text-slate-500 mt-1">{tidLinje}</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>
          <div className="mt-3 flex items-center gap-3 p-3 rounded-md bg-slate-50 border border-slate-200">
            <div className="w-8 h-8 rounded-full bg-amber-100 grid place-items-center text-amber-700 text-xs font-semibold">{init}</div>
            <div className="flex-1">
              <div className="text-sm font-medium text-slate-800" data-testid="text-kunde">{r.kunde}</div>
              <div className="text-[11px] text-slate-500" data-testid="text-kontakt">{detalj.kontakt.epost} — {detalj.kontakt.tlf}</div>
            </div>
            <button className="text-[11px] text-slate-600 hover:underline" data-testid="link-kunde360">Vis kunde 360 →</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Produktlinjer</div>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {(detalj.linjer ?? []).map((l, i) => (
                <li key={i} className="flex items-center justify-between px-3 py-2.5" data-testid={`row-linje-${i}`}>
                  <div>
                    <div className="text-sm text-slate-800">{l.navn}</div>
                    <div className="text-[11px] text-slate-500">{l.antall} stk</div>
                  </div>
                  <div className="text-sm font-semibold tabular-nums">{l.sum}</div>
                </li>
              ))}
            </ul>
          </section>

          <div className="grid grid-cols-2 gap-4">
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Betaling</div>
              <div className="rounded-md border border-slate-200 p-3 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">Metode</span><span className="font-medium text-slate-800" data-testid="text-betalingsmetode">{detalj.betaling.metode}</span></div>
                <div className="flex justify-between mt-1"><span className="text-slate-500">Sum</span><span className="font-semibold tabular-nums" data-testid="text-belop">{r.belop ?? "kr 1 890"}</span></div>
                <div className="flex justify-between mt-1"><span className="text-slate-500">Ref.</span><span className="font-mono text-[12px] text-slate-700" data-testid="text-betalingsref">{detalj.betaling.ref}</span></div>
              </div>
            </section>
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Leveringsadresse</div>
              <div className="rounded-md border border-slate-200 p-3 text-sm leading-snug text-slate-700" data-testid="text-leveringsadresse">
                <div className="font-medium text-slate-900">{r.kunde}</div>
                <div>{detalj.adresse.gate}</div>
                <div>{detalj.adresse.postnr} {detalj.adresse.by}</div>
                <div className="text-[11px] text-slate-500 mt-1">{detalj.adresse.frakt}</div>
              </div>
            </section>
          </div>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Tidslinje</div>
            <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
              {(detalj.tidslinje ?? []).map((t, i) => (
                <li key={`step-${i}`} className="relative" data-testid={`step-${i}`}>
                  <span className={`absolute -left-[22px] top-0.5 w-3 h-3 rounded-full grid place-items-center text-[8px] ${t.ferdig ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-500"}`}>
                    {t.ferdig ? "✓" : "◯"}
                  </span>
                  <div className="text-sm text-slate-800 flex items-center gap-2">
                    {t.tekst}
                    {!t.ferdig && <span className="text-[11px] text-slate-500">— venter</span>}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">{t.tid}</div>
                </li>
              ))}
              {(tidslinjeNotater ?? []).map((n, i) => (
                <li key={`tidslinje-notat-${n.id ?? i}`} className="relative" data-testid={`step-notat-${i}`}>
                  <span className="absolute -left-[22px] top-0.5 w-3 h-3 rounded-full grid place-items-center text-[8px] bg-amber-500 text-white">✎</span>
                  <div className="text-sm text-slate-800">Internt notat lagt til</div>
                  <div className="text-[11px] text-slate-500">
                    {n.av} — {n.tid}
                    {n.endret && <span className="ml-1 text-slate-400">· Redigert {n.endret}</span>}
                  </div>
                  <div className="text-[12px] text-slate-600 mt-0.5 italic">«{n.tekst}»</div>
                </li>
              ))}
            </ol>
          </section>

          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">Interne notater</div>
              {sistLagret && (
                <div className="text-[11px] text-emerald-700 flex items-center gap-1" data-testid="text-notat-lagret">
                  <span>✓</span> Lagret {sistLagret}
                </div>
              )}
            </div>
            {notater.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-notat-tom">
                Ingen interne notater på denne ordren ennå.
              </div>
            ) : (
              <div className="space-y-2">
                {(notater ?? []).map((n, i) => {
                  const id = n.id ?? `idx-${i}`;
                  const erRediger = redigerer === id;
                  const erBekreft = bekreftSlett === id;
                  const visKnapper = kanRedigere(n);
                  return (
                    <div key={id} className="rounded-md border border-slate-200 p-3 text-sm space-y-2" data-testid={`notat-${i}`}>
                      {erRediger ? (
                        <>
                          <textarea
                            rows={2}
                            value={redigerUtkast}
                            onChange={(e) => setRedigerUtkast(e.target.value)}
                            className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
                            data-testid={`textarea-rediger-notat-${i}`}
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={avbrytRediger}
                              className="text-[12px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                              data-testid={`btn-avbryt-rediger-notat-${i}`}
                            >
                              Avbryt
                            </button>
                            <button
                              type="button"
                              onClick={() => lagreRediger(id)}
                              disabled={redigerUtkast.trim().length === 0}
                              className="text-[12px] bg-slate-900 text-white rounded px-2 py-1 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                              data-testid={`btn-lagre-rediger-notat-${i}`}
                            >
                              Lagre endring
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-slate-700" data-testid={`text-notat-tekst-${i}`}>{n.tekst}</div>
                          <div className="flex items-center justify-between">
                            <div className="text-[11px] text-slate-500">
                              {n.av} — {n.tid}
                              {n.endret && (
                                <span className="ml-1 text-slate-400" data-testid={`text-notat-redigert-${i}`}>
                                  · Redigert {n.endret}
                                </span>
                              )}
                            </div>
                            {visKnapper && !erBekreft && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => startRediger(id, n.tekst)}
                                  className="text-[11px] text-slate-600 hover:text-slate-900 hover:underline"
                                  data-testid={`btn-rediger-notat-${i}`}
                                >
                                  Rediger
                                </button>
                                <span className="text-slate-300">·</span>
                                <button
                                  type="button"
                                  onClick={() => setBekreftSlett(id)}
                                  className="text-[11px] text-rose-600 hover:text-rose-800 hover:underline"
                                  data-testid={`btn-slett-notat-${i}`}
                                >
                                  Slett
                                </button>
                              </div>
                            )}
                            {!visKnapper && (
                              <LaastForklaring forfatter={n.av} testid={`laast-notat-${i}`} />
                            )}
                          </div>
                          {erBekreft && (
                            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700 flex items-center justify-between" data-testid={`bekreft-slett-notat-${i}`}>
                              <span>Slett dette notatet permanent?</span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setBekreftSlett(null)}
                                  className="text-[12px] border border-rose-200 rounded px-2 py-1 hover:bg-rose-100"
                                  data-testid={`btn-avbryt-slett-notat-${i}`}
                                >
                                  Avbryt
                                </button>
                                <button
                                  type="button"
                                  onClick={() => slettNotat(id)}
                                  className="text-[12px] bg-rose-600 text-white rounded px-2 py-1 hover:bg-rose-700"
                                  data-testid={`btn-bekreft-slett-notat-${i}`}
                                >
                                  Slett
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {refusjonNotat && (
              <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-refusjon-notat">
                {refusjonNotat}
              </div>
            )}
            <textarea
              rows={2}
              value={utkast}
              onChange={(e) => setUtkast(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  lagreNotat();
                }
              }}
              placeholder="Skriv et internt notat — ⌘+Enter for å lagre"
              className="mt-2 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
              data-testid="textarea-notat"
            />
            {lagringsFeil && (
              <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-notat-feil">
                {lagringsFeil}
              </div>
            )}
            <div className="flex justify-end mt-2">
              <button
                type="button"
                onClick={lagreNotat}
                disabled={utkast.trim().length === 0}
                className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                data-testid="btn-lagre-notat"
              >
                Lagre notat
              </button>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-refunder">Refunder ↶</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-paa-nytt">Send på nytt</button>
          <Link
            href={`/admin/p/KvitteringMal?ordre=${encodeURIComponent(r.id.replace(/^#/, ""))}`}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-vis-kvittering"
          >
            ▤ Vis kvittering
          </Link>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
      </div>
    </div>
  );
}

export default function OrdreDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <OrdreDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
